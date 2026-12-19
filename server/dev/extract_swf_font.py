#!/usr/bin/env python3
"""Extrait une police embarquée d'un SWF (tag DefineFont3) et la rend en atlas bitmap.

Java n'étant pas installé (ffdec inutilisable), on lit directement les contours
vectoriels des glyphes : DefineFont3 stocke des SHAPE records en unités de 1/20 em
(EM_SQUARE = 1024*20). On les rastérise à la taille voulue pour obtenir exactement
le rendu pixel de la police d'origine (ici 04b03, celle des titres de cartes).

Sortie : un PNG d'atlas + un JSON {char: {x, y, w}} pour le rendu.
"""
import os
import json
import struct
import sys
import zlib

EM = 1024 * 20  # DefineFont3 : coordonnées en 1/20 d'unité d'em


class Bits:
    def __init__(self, data, pos=0):
        self.d = data
        self.bytepos = pos
        self.bitpos = 0

    def align(self):
        if self.bitpos:
            self.bitpos = 0
            self.bytepos += 1

    def ub(self, n):
        v = 0
        for _ in range(n):
            bit = (self.d[self.bytepos] >> (7 - self.bitpos)) & 1
            v = (v << 1) | bit
            self.bitpos += 1
            if self.bitpos == 8:
                self.bitpos = 0
                self.bytepos += 1
        return v

    def sb(self, n):
        if n == 0:
            return 0
        v = self.ub(n)
        if v & (1 << (n - 1)):
            v -= (1 << n)
        return v


def load_swf(path):
    d = open(path, 'rb').read()
    if d[:3] == b'CWS':
        return d[:8] + zlib.decompress(d[8:])
    if d[:3] == b'FWS':
        return d
    raise SystemExit('signature SWF inconnue: %r' % d[:3])


def iter_tags(body):
    p = 8
    nbits = body[p] >> 3
    p += ((5 + nbits * 4) + 7) // 8
    p += 4
    while p < len(body):
        if p + 2 > len(body):
            break
        cl = struct.unpack_from('<H', body, p)[0]
        p += 2
        code, ln = cl >> 6, cl & 0x3F
        if ln == 0x3F:
            ln = struct.unpack_from('<I', body, p)[0]
            p += 4
        yield code, p, ln
        p += ln
        if code == 0:
            break


def parse_shape(data, pos):
    """Lit un SHAPE record de glyphe, renvoie une liste de contours (listes de points)."""
    b = Bits(data, pos)
    nfill = b.ub(4)
    nline = b.ub(4)
    contours, cur = [], []
    x = y = 0
    while True:
        if b.ub(1):  # edge
            straight = b.ub(1)
            nb = b.ub(4) + 2
            if straight:
                if b.ub(1):  # general line
                    dx, dy = b.sb(nb), b.sb(nb)
                else:
                    if b.ub(1):
                        dx, dy = 0, b.sb(nb)
                    else:
                        dx, dy = b.sb(nb), 0
                x += dx
                y += dy
                cur.append((x, y))
            else:  # quadratique : on échantillonne la courbe
                cx, cy = x + b.sb(nb), y + b.sb(nb)
                ax, ay = cx + b.sb(nb), cy + b.sb(nb)
                x0, y0 = (cur[-1] if cur else (x, y))
                for i in range(1, 7):
                    t = i / 6
                    mt = 1 - t
                    cur.append((mt * mt * x0 + 2 * mt * t * cx + t * t * ax,
                                mt * mt * y0 + 2 * mt * t * cy + t * t * ay))
                x, y = ax, ay
        else:
            flags = b.ub(5)
            if flags == 0:  # EndShapeRecord
                break
            if flags & 0x01:  # StateMoveTo
                mb = b.ub(5)
                x, y = b.sb(mb), b.sb(mb)
                if len(cur) > 1:
                    contours.append(cur)
                cur = [(x, y)]
            if flags & 0x02:
                b.ub(nfill)      # fill style 0
            if flags & 0x04:
                b.ub(nfill)      # fill style 1
            if flags & 0x08:
                b.ub(nline)      # line style
            if flags & 0x10:     # StateNewStyles : non utilisé par les glyphes
                break
    if len(cur) > 1:
        contours.append(cur)
    return contours


def parse_definefont3(body, pos):
    fid = struct.unpack_from('<H', body, pos)[0]
    p = pos + 2
    flags = body[p]; p += 1
    wide_offsets = bool(flags & 0x08)
    p += 1                      # LanguageCode
    nl = body[p]; p += 1
    name = body[p:p + nl].decode('latin1', 'ignore'); p += nl
    count = struct.unpack_from('<H', body, p)[0]; p += 2
    table = p
    fmt, size = ('<I', 4) if wide_offsets else ('<H', 2)
    offsets = [struct.unpack_from(fmt, body, table + i * size)[0] for i in range(count)]
    # CodeTableOffset suit la table des offsets ; il est relatif au début de celle-ci
    code_table_offset = struct.unpack_from(fmt, body, table + count * size)[0]
    glyphs = [parse_shape(body, table + off) for off in offsets]
    codes_pos = table + code_table_offset
    codes = [struct.unpack_from('<H', body, codes_pos + i * 2)[0] for i in range(count)]
    return fid, name, dict(zip(codes, glyphs))


def inside(px_, py_, contours):
    """Règle even-odd : un point est dans la forme si un rayon la traverse un nombre
    impair de fois. Les contours intérieurs creusent donc naturellement les trous."""
    n = 0
    for c in contours:
        for i in range(len(c)):
            x1, y1 = c[i]
            x2, y2 = c[(i + 1) % len(c)]
            if (y1 > py_) != (y2 > py_):
                xin = x1 + (py_ - y1) * (x2 - x1) / (y2 - y1)
                if xin > px_:
                    n += 1
    return n % 2 == 1


def render(glyphs, px, chars):
    """Rastérise les glyphes en échantillonnant le centre de chaque pixel.

    04b03 est une police pixel : elle doit être rendue sans anti-aliasing ni
    suréchantillonnage, sinon les traits s'épaississent et les contre-formes
    (trous des lettres) se bouchent."""
    from PIL import Image
    import math
    unit = EM / px                 # unités SWF par pixel
    # hauteur de boîte et ligne de base déduites de l'étendue verticale réelle des
    # glyphes, pour que la police s'adapte à n'importe quelle taille demandée
    allpts = [p for ch in chars if ord(ch) in glyphs
              for c in glyphs[ord(ch)] for p in c]
    if not allpts:
        return {}, {}
    ymin = min(p[1] for p in allpts)
    ymax = max(p[1] for p in allpts)
    base_row = math.ceil(-ymin / unit) + 1
    height = base_row + math.ceil(max(ymax, 0) / unit) + 1
    out, meta = {}, {}
    for ch in chars:
        cont = glyphs.get(ord(ch))
        if not cont:
            continue
        pts = [p for c in cont for p in c]
        if not pts:
            continue
        adv = round(max(p[0] for p in pts) / unit)
        w = max(1, adv + 1)
        img = Image.new('L', (w, height), 0)
        for j in range(height):
            gy = (j + 0.5 - base_row) * unit
            for i in range(w):
                gx = (i + 0.5) * unit
                if inside(gx, gy, cont):
                    img.putpixel((i, j), 255)
        bbox = img.getbbox()
        if not bbox:
            meta[ch] = {'blank': True, 'w': max(2, adv)}
            continue
        out[ch] = (img, bbox)
        meta[ch] = {'w': adv}
    return out, meta


def main():
    swf = sys.argv[1] if len(sys.argv) > 1 else \
        os.path.join(os.environ.get('FLASH_SRC', 'flash_src'), 'Snake_flash/clients/arene/swf/game.swf')
    want = sys.argv[2] if len(sys.argv) > 2 else '04b03'
    size = int(sys.argv[3]) if len(sys.argv) > 3 else 8
    outpng = sys.argv[4] if len(sys.argv) > 4 else '/tmp/font.png'
    outjson = outpng.rsplit('.', 1)[0] + '.json'

    body = load_swf(swf)
    found = None
    for code, pos, ln in iter_tags(body):
        if code == 75:
            fid, name, glyphs = parse_definefont3(body, pos)
            if name.lower() == want.lower():
                found = (name, glyphs)
                break
    if not found:
        raise SystemExit('police %r introuvable' % want)
    name, glyphs = found

    chars = ("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
             "0123456789 .,:;!?'\"()[]/\\-+*=%&#@_<>àâäçéèêëîïôöùûüÀÂÄÇÉÈÊËÎÏÔÖÙÛÜ")
    rendered, meta = render(glyphs, size, chars)

    from PIL import Image
    pad = 1
    total = sum(im.crop(bb).width + pad for im, bb in rendered.values()) + pad
    maxh = max(im.crop(bb).height for im, bb in rendered.values())
    atlas = Image.new('RGBA', (total, maxh), (0, 0, 0, 0))
    info, x = {}, pad
    # top commun = position la plus haute rencontrée, pour aligner les glyphes
    tops = [bb[1] for _, bb in rendered.values()]
    ref_top = min(tops)
    for ch, (im, bb) in rendered.items():
        g = im.crop(bb)
        rgba = Image.new('RGBA', g.size, (255, 255, 255, 0))
        rgba.putalpha(g)
        y = bb[1] - ref_top
        atlas.alpha_composite(rgba, (x, y))
        info[ch] = {'x': x, 'y': y, 'w': g.width, 'h': g.height, 'adv': meta[ch]['w']}
        x += g.width + pad
    for ch, m in meta.items():
        if m.get('blank'):
            info[ch] = {'blank': True, 'adv': m['w']}
    atlas.save(outpng)
    json.dump({'size': size, 'height': maxh, 'glyphs': info},
              open(outjson, 'w'), ensure_ascii=False)
    print(f"police '{name}' -> {outpng} ({atlas.width}x{atlas.height}), "
          f"{len(rendered)} glyphes, méta -> {outjson}")


if __name__ == '__main__':
    main()
