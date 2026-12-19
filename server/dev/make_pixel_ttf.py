#!/usr/bin/env python3
"""Convertit les atlas bitmap du jeu (font/*.png + *.json) en vraies polices TTF,
pour pouvoir les utiliser dans du HTML (page admin) et pas seulement sur canvas.

Les polices d'origine sont des polices pixel : chaque glyphe se réduit à un jeu de
rectangles alignés sur la grille. On les fusionne en rectangles maximaux, puis on
écrit un TTF minimal (head/hhea/maxp/hmtx/cmap/glyf/loca/name/post/OS-2) à la main —
fonttools n'est pas installable ici (PEP 668, pas d'ensurepip).

unitsPerEm = 1024 avec 128 unités par pixel de design : à font-size 8px un pixel de
la fonte vaut 1 pixel écran, à 16px il en vaut 2 exactement. Les arêtes tombent donc
sur des bornes entières et le rendu reste net, sans anticrénelage.
"""
import json, struct, sys, os
from PIL import Image

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # racine du serveur (font/)
UPM = 1024          # unités par em
EM_PX = 8           # les deux polices sont dessinées sur une grille de 8px
PX = UPM // EM_PX   # 128 unités par pixel


# ---------------------------------------------------------------- rasterisation

def glyph_rects(mask, w, h):
    """Fusionne les pixels allumés en rectangles maximaux (runs horizontaux
    étendus vers le bas tant que la ligne suivante porte le même run)."""
    runs = []           # (y, x0, x1) par ligne
    for y in range(h):
        x = 0
        while x < w:
            if mask[y][x]:
                x0 = x
                while x < w and mask[y][x]:
                    x += 1
                runs.append([y, x0, x, False])
            else:
                x += 1
    rects = []
    by_row = {}
    for r in runs:
        by_row.setdefault(r[0], []).append(r)
    for r in runs:
        if r[3]:
            continue
        y0, x0, x1, _ = r
        r[3] = True
        y = y0 + 1
        while True:
            nxt = next((q for q in by_row.get(y, []) if not q[3] and q[1] == x0 and q[2] == x1), None)
            if nxt is None:
                break
            nxt[3] = True
            y += 1
        rects.append((x0, y0, x1, y))     # x0,y0 inclus ; x1,y1 exclus
    return rects


def build_glyph(rects, baseline):
    """Rectangles en pixels (origine coin haut-gauche de la boîte de ligne) ->
    contours TrueType (origine ligne de base, y vers le haut, sens horaire)."""
    contours = []
    for (x0, y0, x1, y1) in rects:
        ax0, ax1 = x0 * PX, x1 * PX
        ay0 = (baseline - y1) * PX      # bas
        ay1 = (baseline - y0) * PX      # haut
        contours.append([(ax0, ay0), (ax0, ay1), (ax1, ay1), (ax1, ay0)])
    return contours


def glyf_entry(contours):
    if not contours:
        return b''
    xs = [p[0] for c in contours for p in c]
    ys = [p[1] for c in contours for p in c]
    xmin, ymin, xmax, ymax = min(xs), min(ys), max(xs), max(ys)
    out = struct.pack('>hhhhh', len(contours), xmin, ymin, xmax, ymax)
    end, n = [], 0
    for c in contours:
        n += len(c)
        end.append(n - 1)
    out += struct.pack(f'>{len(end)}H', *end)
    out += struct.pack('>H', 0)                      # instructions
    out += bytes([0x01]) * n                         # tous les points sur la courbe
    px = 0
    xb = b''
    for c in contours:
        for p in c:
            xb += struct.pack('>h', p[0] - px)
            px = p[0]
    py = 0
    yb = b''
    for c in contours:
        for p in c:
            yb += struct.pack('>h', p[1] - py)
            py = p[1]
    return out + xb + yb


# ------------------------------------------------------------------- tables TTF

def pad4(b):
    return b + b'\0' * (-len(b) % 4)


def checksum(b):
    b = pad4(b)
    return sum(struct.unpack(f'>{len(b)//4}I', b)) & 0xFFFFFFFF


def make_cmap(cmap):
    """format 4, plateformes 3/1 et 0/3."""
    codes = sorted(cmap)
    # idDelta suppose un segment contigu EN CODEPOINTS ET EN GLYPHES : on coupe dès
    # que l'un des deux saute (l'espace est ajouté en dernier et casse sa plage).
    segs, i = [], 0
    while i < len(codes):
        j = i
        while (j + 1 < len(codes) and codes[j + 1] == codes[j] + 1
               and cmap[codes[j + 1]] == cmap[codes[j]] + 1):
            j += 1
        segs.append((codes[i], codes[j]))
        i = j + 1
    segs.append((0xFFFF, 0xFFFF))
    n = len(segs)
    ends = [s[1] for s in segs]
    starts = [s[0] for s in segs]
    deltas, ranges = [], []
    for (s, e) in segs:
        deltas.append(1 if s == 0xFFFF else (cmap[s] - s) & 0xFFFF)
        ranges.append(0)
    for (s, e) in segs:
        if s == 0xFFFF:
            continue
        d = (cmap[s] - s) & 0xFFFF
        assert all(((cmap[c] - c) & 0xFFFF) == d for c in range(s, e + 1)), 'segment non contigu'
    sr = 2 * (2 ** (n.bit_length() - 1))
    es = (n.bit_length() - 1)
    sub = struct.pack('>HHHHHHH', 4, 16 + 8 * n, 0, n * 2, sr, es, n * 2 - sr)
    sub += struct.pack(f'>{n}H', *ends) + struct.pack('>H', 0)
    sub += struct.pack(f'>{n}H', *starts)
    sub += struct.pack(f'>{n}H', *deltas)
    sub += struct.pack(f'>{n}H', *ranges)
    head = struct.pack('>HH', 0, 2)
    head += struct.pack('>HHI', 3, 1, 4 + 8 * 2)
    head += struct.pack('>HHI', 0, 3, 4 + 8 * 2)
    return head + sub


def make_name(family, style):
    full = f'{family} {style}'
    ps = (family + '-' + style).replace(' ', '')
    entries = [(1, family), (2, style), (3, f'{family}:{style}'), (4, full),
               (5, 'Version 1.000'), (6, ps)]
    recs, strings = b'', b''
    for nid, val in entries:
        data = val.encode('utf-16-be')
        recs += struct.pack('>HHHHHH', 3, 1, 0x409, nid, len(data), len(strings))
        strings += data
    return struct.pack('>HHH', 0, len(entries), 6 + 12 * len(entries)) + recs + strings


def make_os2(asc, desc, avg, wmax, first, last, cap, xh):
    o = struct.pack('>Hh', 4, avg)                        # version, xAvgCharWidth
    o += struct.pack('>HH', 400, 5)                       # weightClass, widthClass
    o += struct.pack('>H', 0)                             # fsType
    o += struct.pack('>hhhhhhhhhh', 512, 512, 0, 0, 512, 512, 0, 256, 0, 0)  # subscript/superscript/strikeout
    o += struct.pack('>h', 0)                             # sFamilyClass
    o += bytes([2, 0, 5, 9, 0, 0, 0, 0, 0, 0])            # PANOSE (monospacé/pixel)
    o += struct.pack('>IIII', 1, 0, 0, 0)                 # ulUnicodeRange
    o += b'KTSN'                                          # achVendID
    o += struct.pack('>H', 0x0040)                        # fsSelection : REGULAR
    o += struct.pack('>HH', first, last)
    o += struct.pack('>hhh', asc, -desc, 0)               # sTypo*
    o += struct.pack('>HH', asc, desc)                    # usWin*
    o += struct.pack('>II', 1, 0)                         # ulCodePageRange
    o += struct.pack('>hh', xh, cap)                      # sxHeight, sCapHeight
    o += struct.pack('>HHH', 0x20, 0x20, 2)               # default/break char, maxContext
    return o


def build_ttf(tables):
    order = sorted(tables)
    n = len(order)
    sr = 16 * (2 ** (n.bit_length() - 1))
    header = struct.pack('>IHHHH', 0x00010000, n, sr, n.bit_length() - 1, 16 * n - sr)
    off = 12 + 16 * n
    recs, body = b'', b''
    for tag in order:
        data = tables[tag]
        recs += struct.pack('>4sIII', tag.encode(), checksum(data), off, len(data))
        body += pad4(data)
        off += len(pad4(data))
    font = header + recs + body
    # checkSumAdjustment dans head
    hi = order.index('head')
    hoff = 12 + 16 * n + sum(len(pad4(tables[t])) for t in order[:hi])
    adj = (0xB1B0AFBA - checksum(font)) & 0xFFFFFFFF
    return font[:hoff + 8] + struct.pack('>I', adj) + font[hoff + 12:]


# ----------------------------------------------------------------------- pilote

def convert(name, family):
    meta = json.load(open(f'{HERE}/font/{name}.json'))
    img = Image.open(f'{HERE}/font/{name}.png').convert('RGBA')
    px = img.load()
    glyphs = meta['glyphs']

    # ligne de base = bas des majuscules (pas de descendante sur 'A'/'0')
    ref = [c for c in 'AEHMTX0123456789' if c in glyphs]
    baseline = max(glyphs[c]['y'] + glyphs[c]['h'] for c in ref)
    bottom = min(img.height, max(g['y'] + g['h'] for g in glyphs.values()))
    ascent, descent = baseline, bottom - baseline

    chars = sorted(glyphs, key=ord)

    # 04b03 ne contient aucune lettre accentuée : ses 32 codes > 127 renvoient tous
    # vers un même glyphe de remplissage de 34 octets dans le SWF, qui ne ressemble à
    # rien. On les écarte pour qu'ils basculent sur la police suivante de la pile CSS
    # au lieu d'afficher ce pavé. Détection : une même empreinte pixel partagée par au
    # moins trois codes > 127.
    def sig(ch):
        g = glyphs[ch]
        hh = min(g['h'], img.height - g['y'])
        return tuple(tuple(px[g['x'] + x, g['y'] + y][3] > 128 for x in range(g['w']))
                     for y in range(hh))

    shared = {}
    for ch in chars:
        if ord(ch) > 127:
            shared.setdefault(sig(ch), []).append(ch)
    bogus = {c for grp in shared.values() if len(grp) >= 3 for c in grp}
    if bogus:
        print(f'  {name}: {len(bogus)} glyphes de remplissage écartés '
              f'({"".join(sorted(bogus))})')
        chars = [c for c in chars if c not in bogus]

    order = ['.notdef'] + chars
    cmap, glyf, hmtx = {}, [glyf_entry([])], [(round(EM_PX * PX / 2), 0)]

    for ch in chars:
        g = glyphs[ch]
        w, h = g['w'], g['h']
        # l'atlas 04b03 fait 7px de haut alors que g/j/p/q/y déclarent h=6 à y=2 :
        # leur dernière rangée manque. On clampe pour rester fidèle à ce que le jeu
        # affiche réellement (drawImage lit la même zone tronquée).
        h = min(h, img.height - g['y'])
        mask = [[px[g['x'] + x, g['y'] + y][3] > 128 for x in range(w)] for y in range(h)]
        rects = glyph_rects(mask, w, h)
        # décalage vertical : g['y'] est le haut du glyphe dans la boîte de ligne
        rects = [(x0, y0 + g['y'], x1, y1 + g['y']) for (x0, y0, x1, y1) in rects]
        contours = build_glyph(rects, baseline)
        glyf.append(glyf_entry(contours))
        adv = (g['adv'] + 1) * PX          # BitmapFont.measure() ajoute 1px d'interlettre
        lsb = min((r[0] for r in rects), default=0) * PX
        hmtx.append((adv, lsb))
        cmap[ord(ch)] = len(glyf) - 1

    # L'espace est absent des atlas : BitmapFont.draw() lui applique son cas de repli
    # `(g ? g.adv : 2) + 1`, soit 3px. On reproduit exactement cette chasse.
    if 0x20 not in cmap:
        glyf.append(glyf_entry([]))
        hmtx.append((3 * PX, 0))
        cmap[0x20] = len(glyf) - 1

    loca, off, gdata = [], 0, b''
    for g in glyf:
        loca.append(off)
        gdata += pad4(g)
        off += len(pad4(g))
    loca.append(off)

    ng = len(glyf)
    advs = [m[0] for m in hmtx]
    allx = []
    for ch in chars:
        g = glyphs[ch]
        allx.append(g['w'] * PX)

    t = {}
    t['glyf'] = gdata
    t['loca'] = struct.pack(f'>{len(loca)}I', *loca)
    t['head'] = (struct.pack('>IIIIHH', 0x00010000, 0x00010000, 0, 0x5F0F3CF5, 0x0003, UPM)
                 + struct.pack('>qq', 0, 0)
                 + struct.pack('>hhhh', 0, -descent * PX, max(allx or [PX]), ascent * PX)
                 + struct.pack('>HHhhh', 0, 8, 2, 1, 0))
    t['hhea'] = (struct.pack('>Ihhh', 0x00010000, ascent * PX, -descent * PX, 0)
                 + struct.pack('>Hhhh', max(advs), 0, 0, max(allx or [PX]))
                 + struct.pack('>hhh', 1, 0, 0)
                 + struct.pack('>hhhh', 0, 0, 0, 0)
                 + struct.pack('>hH', 0, ng))
    t['maxp'] = (struct.pack('>IH', 0x00010000, ng)
                 + struct.pack('>HHHHHHHHHHHHH', 256, 64, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0))
    t['hmtx'] = b''.join(struct.pack('>Hh', a, l) for a, l in hmtx)
    t['cmap'] = make_cmap(cmap)
    t['name'] = make_name(family, 'Regular')
    t['post'] = struct.pack('>IIhhIIIII', 0x00030000, 0, 0, 0, 0, 0, 0, 0, 0)
    capc = [c for c in 'AEHX' if c in glyphs]
    cap = (baseline - min(glyphs[c]['y'] for c in capc)) * PX if capc else ascent * PX
    xhc = [c for c in 'xzvw' if c in glyphs]
    xh = (baseline - min(glyphs[c]['y'] for c in xhc)) * PX if xhc else cap
    t['OS/2'] = make_os2(ascent * PX, descent * PX, sum(advs) // len(advs),
                         max(advs), min(cmap), max(cmap), cap, xh)

    ttf = build_ttf(t)
    return ttf, dict(ascent=ascent, descent=descent, baseline=baseline, glyphs=ng,
                     advances={c: glyphs[c]['adv'] + 1 for c in chars},
                     dropped=''.join(sorted(bogus)))


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else f'{HERE}/font'
    for name, family in [('04b03', 'Snake04b03'), ('nokia', 'SnakeNokia'), ('upheavel', 'SnakeUpheavel')]:
        ttf, info = convert(name, family)
        path = f'{out}/{name}.ttf'
        open(path, 'wb').write(ttf)
        print(f"{name:8s} -> {path}  {len(ttf)} o  "
              f"asc {info['ascent']}px desc {info['descent']}px  {info['glyphs']} glyphes")
        json.dump({'advances': info['advances'], 'dropped': info['dropped']},
                  open(f'{HERE}/font_{name}_adv.json', 'w'), ensure_ascii=False)
