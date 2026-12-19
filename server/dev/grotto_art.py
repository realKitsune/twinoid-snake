#!/usr/bin/env python3
"""Propositions d'illustration pour la carte GROTTO (idx 137), 37x43, style Snake.

Contraintes relevées sur les 131 illustrations existantes :
  - 37x43 pixels, palette restreinte et saturée, aucun anti-aliasing
  - ombrages lisses (rampes de 3-4 tons), pas de bruit pixel à pixel
  - fond en bandes / dégradé diagonal, sujet centré à fort contraste
  - le blanc pur (255,255,255) est la couleur-clé de transparence -> interdit
"""
import math
import os

from PIL import Image

W, H = 37, 43


# --------------------------------------------------------------------------- utilitaires
def mix(a, b, t):
    t = max(0.0, min(1.0, t))
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def ramp(cols, t):
    """Rampe de couleurs à paliers francs (pas d'interpolation : rendu pixel-art)."""
    t = max(0.0, min(0.9999, t))
    return cols[int(t * len(cols))]


class Art:
    def __init__(self, bg=(0, 0, 0)):
        self.px = [[bg] * W for _ in range(H)]

    # -- accès
    def set(self, x, y, c):
        x, y = int(x), int(y)
        if 0 <= x < W and 0 <= y < H:
            self.px[y][x] = c

    def get(self, x, y):
        return self.px[int(y)][int(x)]

    # -- remplissages
    def rect(self, x0, y0, x1, y1, c):
        for y in range(max(0, int(y0)), min(H, int(y1) + 1)):
            for x in range(max(0, int(x0)), min(W, int(x1) + 1)):
                self.px[y][x] = c

    def each(self, fn):
        """fn(x, y, couleur_actuelle) -> nouvelle couleur ou None."""
        for y in range(H):
            for x in range(W):
                c = fn(x, y, self.px[y][x])
                if c is not None:
                    self.px[y][x] = c

    def vbands(self, cols):
        for y in range(H):
            self.rect(0, y, W - 1, y, ramp(cols, y / H))

    def diag(self, c, x0, wid, slope=1.0):
        for y in range(H):
            s = x0 + y * slope
            for x in range(int(round(s)), int(round(s + wid))):
                self.set(x, y, c)

    def ell(self, cx, cy, rx, ry, c, pred=None):
        for y in range(H):
            for x in range(W):
                if ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1.0:
                    if pred is None or pred(x, y):
                        self.px[y][x] = c

    def poly(self, pts, c):
        ys = [p[1] for p in pts]
        for y in range(max(0, int(min(ys))), min(H, int(max(ys)) + 1)):
            xs = []
            for i in range(len(pts)):
                x1, y1 = pts[i]
                x2, y2 = pts[(i + 1) % len(pts)]
                if (y1 <= y < y2) or (y2 <= y < y1):
                    xs.append(x1 + (y - y1) * (x2 - x1) / (y2 - y1))
            xs.sort()
            for i in range(0, len(xs) - 1, 2):
                for x in range(int(round(xs[i])), int(round(xs[i + 1])) + 1):
                    self.set(x, y, c)

    def line(self, x0, y0, x1, y1, c):
        n = int(max(abs(x1 - x0), abs(y1 - y0))) + 1
        for i in range(n):
            t = i / max(1, n - 1)
            self.set(round(x0 + (x1 - x0) * t), round(y0 + (y1 - y0) * t), c)

    def rim(self, inside, c, offs=((-1, 0), (1, 0), (0, -1), (0, 1))):
        """Cerne d'1 px autour des zones dont la couleur appartient à `inside`."""
        hits = [(x, y) for y in range(H) for x in range(W)
                if self.px[y][x] not in inside
                and any(0 <= x + dx < W and 0 <= y + dy < H
                        and self.px[y + dy][x + dx] in inside for dx, dy in offs)]
        for x, y in hits:
            self.px[y][x] = c

    # Les 131 illustrations sorties tiennent en 5 à 46 couleurs (médiane 14). Les
    # dégradés calculés en montent facilement à plusieurs centaines : hors style, et
    # au-delà de 256 le .gif d'accompagnement ne peut plus être fidèle à l'atlas.
    MAX_COLORS = 40

    def image(self):
        im = Image.new('RGB', (W, H))
        im.putdata([self.px[y][x] for y in range(H) for x in range(W)])
        if len(set(im.getdata())) > Art.MAX_COLORS:
            im = im.quantize(colors=Art.MAX_COLORS, method=Image.MEDIANCUT).convert('RGB')
        # le blanc pur est la couleur-clé de transparence du moteur : on l'évite
        im.putdata([(254, 254, 254) if p == (255, 255, 255) else p for p in im.getdata()])
        return im


_FRUIT_ATLAS = None
_FRUIT_CACHE = {}


def fruit_sprite(gid, target_h):
    """Découpe le fruit `gid` dans gfx/fruits.png (tuiles 32x32, 20 colonnes) et le
    réduit à `target_h` px de haut.

    Le plus proche voisin décime le tramé des sprites (le fruit se transforme en
    grille de points) : on moyenne donc les zones, puis on raccroche chaque couleur
    obtenue à la plus proche du sprite d'origine — aucune teinte n'est inventée."""
    global _FRUIT_ATLAS
    if (gid, target_h) in _FRUIT_CACHE:
        return _FRUIT_CACHE[(gid, target_h)]
    if _FRUIT_ATLAS is None:
        im = Image.open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../web/gfx/fruits.png')).convert('RGBA')
        px = im.load()
        for y in range(im.height):
            for x in range(im.width):
                if px[x, y][:3] == (255, 255, 255):   # couleur-clé de transparence
                    px[x, y] = (0, 0, 0, 0)
        _FRUIT_ATLAS = im
    cx, cy = (gid % 20) * 32, (gid // 20) * 32
    tile = _FRUIT_ATLAS.crop((cx, cy, cx + 32, cy + 32))
    tile = tile.crop(tile.getbbox())
    pal = sorted({tile.getpixel((x, y))[:3] for y in range(tile.height)
                  for x in range(tile.width) if tile.getpixel((x, y))[3]})

    # étale la couleur dans le transparent avant de réduire : sinon le noir des
    # pixels vides bave sur le contour du fruit
    bleed = tile.copy()
    bp = bleed.load()
    for _ in range(3):
        holes = [(x, y) for y in range(bleed.height) for x in range(bleed.width)
                 if not bp[x, y][3]]
        for x, y in holes:
            near = [bp[x + dx, y + dy] for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1))
                    if 0 <= x + dx < bleed.width and 0 <= y + dy < bleed.height
                    and bp[x + dx, y + dy][3]]
            if near:
                bp[x, y] = (sum(c[0] for c in near) // len(near),
                            sum(c[1] for c in near) // len(near),
                            sum(c[2] for c in near) // len(near), 0)

    sc = target_h / max(tile.width, tile.height)
    w, h = max(1, round(tile.width * sc)), max(1, round(tile.height * sc))
    rgb = bleed.convert('RGB').resize((w, h), Image.BOX)
    alpha = tile.getchannel('A').resize((w, h), Image.BOX)
    sp = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    dst = sp.load()
    for y in range(h):
        for x in range(w):
            if alpha.getpixel((x, y)) < 110:
                continue
            c = rgb.getpixel((x, y))
            best = min(pal, key=lambda p: (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2
                       + (p[2] - c[2]) ** 2)
            dst[x, y] = best + (255,)
    _FRUIT_CACHE[(gid, target_h)] = sp
    return sp


def paste_fruit(a, gid, cx, cy, target_h, shadow=None):
    """Colle le fruit centré sur (cx, cy), avec une ombre de contact optionnelle."""
    sp = fruit_sprite(gid, target_h)
    px = sp.load()
    # origine entière : arrondir chaque pixel séparément trouerait le sprite
    ox, oy = int(round(cx - sp.width / 2.0)), int(round(cy - sp.height / 2.0))
    if shadow:
        for x in range(sp.width):
            for y in range(sp.height - 1, -1, -1):
                if px[x, y][3]:
                    a.set(ox + x, oy + y + 1, shadow)
                    break
    for y in range(sp.height):
        for x in range(sp.width):
            if px[x, y][3]:
                a.set(ox + x, oy + y, px[x, y][:3])


def ball(a, cx, cy, r, base, hl, dk, out):
    """Fruit sphérique : rampe de lumière en diagonale haut-gauche + cerne d'1 px."""
    for y in range(H):
        for x in range(W):
            d = math.hypot(x - cx, y - cy)
            if d <= r:
                lit = ((cx - x) + (cy - y)) / (2.5 * r) + 0.5
                a.set(x, y, ramp((dk, dk, base, base, base, hl), lit))
            elif d <= r + 0.85:
                a.set(x, y, out)
    a.set(round(cx - r * 0.42), round(cy - r * 0.45), hl)
    a.set(round(cx - r * 0.42), round(cy - r * 0.45) - 1, hl)


# --------------------------------------------------------------------------- A
def art_a():
    """Bouche de grotte dans une falaise herbue, vue de l'extérieur."""
    SKY = [(122, 196, 218), (96, 176, 202), (72, 152, 182), (54, 128, 162)]
    ROCK = [(158, 136, 110), (132, 112, 88), (106, 88, 68), (82, 66, 50), (58, 46, 34)]
    HOLE, HOLE2, HOLE3, HOLE4 = (12, 9, 16), (26, 18, 34), (44, 30, 58), (66, 46, 86)
    GRASS, GRASS_L, GRASS_D = (92, 148, 50), (128, 186, 68), (58, 100, 32)
    a = Art()
    a.vbands(SKY)
    a.diag((146, 216, 234), 1, 6, 0.8)

    # falaise : crête douce, puis facettes éclairées depuis le haut-gauche
    crest = [8 + 3 * math.sin(x * 0.19 + 1.1) + 1.5 * math.sin(x * 0.6) for x in range(W)]
    for x in range(W):
        t0 = int(round(crest[x]))
        for y in range(t0, H):
            lit = (0.10 + (y - t0) / 40.0 + abs(x - 11) / 46.0
                   + 0.10 * math.sin(x * 0.30 + y * 0.11))
            a.set(x, y, ramp(ROCK, lit))
        a.set(x, t0, ROCK[0])
        a.set(x, t0 + 1, ROCK[1])
    # quelques fissures obliques : la roche se lit par ses cassures, pas par des rayures
    for x0, y0, x1, y1 in ((2, 14, 7, 22), (5, 27, 1, 34), (33, 12, 29, 19),
                           (31, 24, 35, 31), (9, 11, 12, 16), (26, 9, 24, 13)):
        a.line(x0, y0, x1, y1, ROCK[4])
        a.line(x0 + 1, y0, x1 + 1, y1, ROCK[1])

    # entrée : arche plein cintre, l'obscurité se referme vers le fond
    for y in range(H):
        for x in range(W):
            u, v = (x - 18) / 8.6, (y - 24) / 12.0
            if (v < 0 and u * u + v * v <= 1.0) or (0 <= v and abs(u) <= 1.0 and y <= 37):
                d = math.hypot((x - 18) / 8.6, (y - 26) / 11.5)
                a.set(x, y, ramp((HOLE, HOLE, HOLE, HOLE2, HOLE3, HOLE4), d * 1.05))
    a.rim({HOLE, HOLE2, HOLE3, HOLE4}, (40, 30, 24))
    for y in range(H):                       # lèvre éclairée sur le pourtour de l'arche
        for x in range(W):
            if a.get(x, y) == (40, 30, 24) and any(
                    a.get(min(W - 1, max(0, x + dx)), min(H - 1, max(0, y + dy)))
                    in (HOLE, HOLE2, HOLE3, HOLE4)
                    for dx, dy in ((0, 1), (1, 0), (-1, 0))):
                a.set(x, y, ROCK[0] if x < 18 else ROCK[2])

    # pied de falaise herbeux
    for x in range(W):
        g = 36 + int(1.4 * math.sin(x * 0.55 + 2))
        a.rect(x, g, x, H - 1, GRASS)
        a.set(x, g, GRASS_L)
        a.rect(x, g + 4, x, H - 1, GRASS_D)

    # deux fruits sortis de la grotte
    ball(a, 14, 36, 3.4, (214, 48, 66), (250, 132, 138), (124, 22, 34), (58, 12, 20))
    ball(a, 24, 38, 3.0, (236, 158, 38), (252, 220, 116), (136, 82, 14), (66, 38, 8))
    a.set(14, 32, (10, 8, 14))               # pépin d'obscurité : profondeur de la grotte
    return a


# --------------------------------------------------------------------------- B
def art_b(fruits=None):
    """Intérieur : stalactites en contre-jour au-dessus d'un lac souterrain.

    `fruits` = liste de (gid, cx, cy, hauteur) prise dans gfx/fruits.png ; à défaut,
    les deux sphères génériques de la version d'origine."""
    GLOW = [(168, 240, 236), (118, 214, 214), (78, 180, 188), (50, 142, 156),
            (34, 106, 124), (24, 76, 96), (16, 52, 70)]
    ROCK, ROCK_L, ROCK_D = (28, 38, 58), (72, 94, 122), (12, 16, 28)
    WATER = [(30, 96, 118), (22, 74, 96), (16, 54, 74), (11, 38, 56)]
    a = Art()
    for y in range(H):                       # halo lumineux au fond de la caverne
        for x in range(W):
            d = math.hypot((x - 18) / 21.0, (y - 22) / 15.0)
            a.set(x, y, ramp(GLOW, 0.06 + d * 0.62))

    for x in range(W):                       # lac : bandes horizontales franches
        for y in range(32, H):
            a.set(x, y, ramp(WATER, (y - 32) / 11.0))
    for y, x0, x1 in ((33, 6, 20), (35, 14, 30), (37, 2, 13), (39, 18, 33), (41, 8, 22)):
        for x in range(x0, x1):
            a.set(x, y, (72, 164, 176))      # reflets

    def spike(cx, basey, tipy, half, lean=0.0):
        """Concrétion en silhouette : flancs concaves, fine arête claire à gauche."""
        span = tipy - basey
        for i in range(abs(span) + 1):
            y = basey + (i if span > 0 else -i)
            t = i / max(1, abs(span))
            hw = half * (1 - t)              # cône franc : pas de traînée d'1 px
            if hw < 0.4:
                continue
            c = cx + lean * t
            x0, x1 = int(round(c - hw)), int(round(c + hw))
            for x in range(x0, x1 + 1):
                a.set(x, y, ROCK)
            if x1 - x0 >= 1:
                a.set(x0, y, ROCK_L)

    a.rect(0, 0, W - 1, 4, ROCK)             # voûte
    for cx, half, tip in ((2, 3.0, 14), (10, 2.6, 20), (18, 3.2, 11),
                          (26, 2.6, 18), (34, 3.0, 13)):
        spike(cx, 4, tip, half, lean=(1.0 if cx < 18 else -1.0))
    for cx, half, tip in ((7, 3.0, 31), (20, 3.4, 27), (31, 2.8, 33)):
        spike(cx, H - 1, tip, half, lean=(-0.8 if cx < 18 else 0.8))
    a.rim({ROCK, ROCK_L}, ROCK_D)

    # fruits posés sur la rive et flottant dans la lumière
    if fruits is None:
        ball(a, 17, 27, 3.6, (222, 52, 62), (252, 136, 132), (124, 26, 30), (48, 12, 18))
        ball(a, 27, 33, 3.0, (240, 180, 40), (252, 230, 124), (140, 100, 14), (56, 40, 8))
    else:
        for gid, cx, cy, hh in fruits:
            paste_fruit(a, gid, cx, cy, hh, shadow=(14, 44, 62))
    for x, y in ((10, 20), (30, 22), (21, 15), (6, 28), (34, 29)):
        a.set(x, y, (188, 240, 240))
    return a


# --------------------------------------------------------------------------- C
def art_c():
    """Grotte de cristaux : amas cyan et violet dans une cavité sombre."""
    ROCK = [(84, 74, 104), (66, 58, 84), (50, 42, 64), (34, 28, 46), (22, 18, 32)]
    CY, CY_L, CY_D, CY_O = (72, 220, 230), (176, 248, 250), (30, 138, 160), (14, 66, 88)
    VI, VI_L, VI_D = (172, 100, 230), (218, 172, 250), (100, 46, 152)
    a = Art()
    for y in range(H):                       # halo froid au centre de la cavité
        for x in range(W):
            d = math.hypot((x - 18) / 18.0, (y - 27) / 20.0)
            a.set(x, y, ramp(((44, 128, 152), (32, 96, 122), (24, 68, 94), (16, 44, 66)), d))

    # silhouette de la cavité (voûte + sol + parois), courbes lisses
    for x in range(W):
        t = 5 + 3.5 * math.sin(x * 0.34 + 0.6) + 1.5 * math.sin(x * 0.9)
        for y in range(0, int(round(t)) + 1):
            a.set(x, y, ramp(ROCK, 0.55 + (int(round(t)) - y) / 22))
        b = H - 4 - 2.5 * abs(math.cos(x * 0.28))
        for y in range(int(round(b)), H):
            a.set(x, y, ramp(ROCK, 0.30 + (y - b) / 16))
    for y in range(H):
        lw = 2 + 2.5 * abs(math.sin(y * 0.22 + 0.9))
        rw = 2 + 2.5 * abs(math.cos(y * 0.19))
        for x in range(0, int(round(lw))):
            a.set(x, y, ramp(ROCK, 0.35 + x / 14))
        for x in range(W - int(round(rw)), W):
            a.set(x, y, ramp(ROCK, 0.60 + (W - x) / 14))

    def crystal(bx, by, half, ln, c, cl, cd, lean=0.0):
        tip = bx + lean
        a.poly([(bx - half, by), (bx + half, by), (tip + half * 0.30, by - ln * 0.72),
                (tip, by - ln), (tip - half * 0.30, by - ln * 0.72)], c)
        a.poly([(bx - half, by), (bx - half * 0.10, by),
                (tip - half * 0.08, by - ln * 0.78), (tip - half * 0.33, by - ln * 0.72)], cl)
        a.poly([(bx + half * 0.42, by), (bx + half, by),
                (tip + half * 0.30, by - ln * 0.72), (tip + half * 0.12, by - ln * 0.78)], cd)

    crystal(8, 38, 3.2, 14, VI, VI_L, VI_D, lean=-1.2)
    crystal(29, 39, 3.0, 12, VI, VI_L, VI_D, lean=1.2)
    crystal(13, 40, 3.0, 17, CY, CY_L, CY_D, lean=-0.8)
    crystal(24, 40, 3.2, 19, CY, CY_L, CY_D, lean=0.8)
    crystal(18, 41, 5.0, 28, CY, CY_L, CY_D)
    a.rim({CY, CY_L, CY_D, VI, VI_L, VI_D}, CY_O)
    for x, y in ((18, 12), (17, 17), (19, 23), (13, 25), (24, 22), (8, 26), (29, 28)):
        a.set(x, y, (214, 250, 252))
    return a


# --------------------------------------------------------------------------- D
def art_d():
    """Vue depuis l'intérieur : la roche encadre un dehors lumineux et fruité."""
    ROCK = [(96, 82, 70), (72, 60, 50), (52, 42, 35), (34, 27, 22), (20, 16, 13)]
    SKY = [(202, 240, 250), (166, 226, 246), (128, 208, 240), (96, 188, 232)]
    a = Art()
    a.vbands(SKY)
    a.ell(25, 9, 6, 6, (252, 246, 190))
    a.ell(25, 9, 4, 4, (254, 252, 226))
    for x in range(W):                       # colline + prairie
        h = 26 + 2.5 * math.sin(x * 0.21 + 0.8)
        for y in range(int(round(h)), H):
            a.set(x, y, ramp(((146, 206, 84), (110, 178, 60), (84, 148, 46), (60, 114, 34)),
                             (y - h) / 18))
    ball(a, 14, 31, 3.4, (216, 50, 64), (250, 132, 136), (124, 24, 32), (58, 12, 18))
    ball(a, 23, 33, 3.0, (238, 168, 40), (252, 224, 116), (138, 92, 14), (64, 42, 8))

    # ouverture découpée dans la roche : contour ondulant, roche presque noire
    def outside(x, y):
        # ouverture large en bas, voûte plus resserrée : une bouche de grotte, pas un ovale
        u = (x - 18.5) / (12.0 + max(0.0, (y - 14)) * 0.30)
        v = (y - 21.0) / 17.0
        ang = math.atan2(v, u)
        wob = 0.11 * math.sin(ang * 2 + 1.2) + 0.07 * math.sin(ang * 4 - 0.6)
        return math.hypot(u, v) > 0.94 + wob

    for y in range(H):
        for x in range(W):
            if outside(x, y):
                a.set(x, y, ROCK[3])
    # dents de roche : elles cassent l'effet « cadre de tableau » du pourtour
    for pts in (((7, 3), (13, 3), (10, 15)), ((21, 2), (27, 2), (25, 12)),
                ((9, 41), (16, 41), (12, 30)), ((24, 41), (31, 41), (26, 32)),
                ((0, 14), (0, 24), (9, 20)), ((36, 16), (36, 27), (28, 23))):
        a.poly(list(pts), ROCK[3])
    rocky = {ROCK[3]}
    # relief : la roche s'éclaircit vers les bords, s'assombrit près de l'ouverture
    for y in range(H):
        for x in range(W):
            if a.get(x, y) not in rocky:
                continue
            d = min(x, y, W - 1 - x, H - 1 - y)
            a.set(x, y, ramp((ROCK[2], ROCK[3], ROCK[4], ROCK[4]), d / 7.0))
    rocky = set(ROCK)
    for x0, y0, x1, y1 in ((3, 6, 6, 13), (33, 5, 30, 12), (4, 33, 8, 39), (34, 31, 30, 38)):
        a.line(x0, y0, x1, y1, ROCK[4])      # fissures
    for y in range(H):                       # liseré lumineux sur la lèvre de l'ouverture
        for x in range(W):
            if a.get(x, y) not in rocky:
                continue
            if any(a.get(min(W - 1, max(0, x + dx)), min(H - 1, max(0, y + dy))) not in rocky
                   for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1))):
                a.set(x, y, ROCK[0])
    return a


# --------------------------------------------------------------------------- E
def art_e():
    """La grotte déverse une cascade de fruits."""
    BG = [(126, 92, 176), (104, 74, 150), (82, 58, 122), (62, 42, 96)]
    ROCK = [(150, 128, 142), (122, 102, 118), (96, 78, 94), (72, 58, 72), (48, 38, 48)]
    HOLE, HOLE2, HOLE3 = (20, 12, 26), (38, 24, 50), (62, 40, 84)
    a = Art()
    a.vbands(BG)
    a.diag((150, 118, 200), 26, 8, -0.55)

    # surplomb rocheux occupant la moitié haute
    for x in range(W):
        base = 25 - 2.2 * math.sin(x * 0.26 + 0.5)
        for y in range(0, int(round(base)) + 1):
            a.set(x, y, ramp(ROCK, 0.20 + (y / 30) + abs(x - 12) / 90))
        a.set(x, int(round(base)), ROCK[4])
        a.set(x, int(round(base)) - 1, ROCK[4])
    for sy, x0, x1 in ((6, 0, 12), (11, 0, 9), (17, 0, 8), (7, 27, 37), (13, 29, 37)):
        for x in range(x0, min(W, x1)):
            a.set(x, sy + int(1.5 * math.sin(x * 0.4)), ROCK[4])

    # bouche béante
    for y in range(H):
        for x in range(W):
            u, v = (x - 18) / 11.0, (y - 19) / 11.0
            if u * u + v * v <= 1.0 or (abs(u) <= 1.0 and 19 <= y <= 25):
                d = math.hypot((x - 18) / 11.0, (y - 20) / 11.0)
                a.set(x, y, ramp((HOLE, HOLE, HOLE2, HOLE3), d * 0.95))
    a.rim({HOLE, HOLE2, HOLE3}, (40, 30, 42))

    # cascade : les fruits sortent en diagonale et s'accumulent en bas
    drops = [(19, 25, 3.2, (216, 52, 64), (250, 134, 136), (124, 26, 34), (56, 14, 18)),
             (12, 30, 3.0, (238, 170, 40), (252, 226, 118), (138, 94, 14), (64, 44, 8)),
             (25, 31, 3.0, (78, 198, 96), (152, 240, 158), (34, 112, 46), (16, 58, 24)),
             (7, 37, 3.2, (172, 100, 230), (218, 172, 250), (100, 46, 152), (52, 20, 84)),
             (17, 38, 3.4, (232, 84, 172), (252, 158, 214), (134, 34, 96), (68, 16, 50)),
             (28, 37, 3.2, (66, 162, 236), (150, 216, 252), (24, 88, 150), (12, 44, 82)),
             (34, 32, 2.6, (240, 222, 66), (252, 246, 162), (140, 126, 18), (68, 60, 10))]
    for cx, cy, r, b, hl, dk, out in drops:
        ball(a, cx, cy, r, b, hl, dk, out)
    for x, y in ((15, 22), (22, 23), (10, 26), (30, 28)):
        a.set(x, y, (206, 182, 240))
    return a


# --------------------------------------------------------------------------- F
def art_f():
    """Grotte au clair de lune : silhouette de colline, entrée éclairée d'une lueur chaude."""
    SKY = [(24, 26, 64), (30, 34, 80), (38, 44, 98), (48, 58, 118)]
    HILL = [(30, 40, 34), (24, 32, 28), (18, 24, 21), (13, 17, 15)]
    GLOW = [(252, 226, 140), (246, 186, 74), (216, 130, 40), (150, 76, 26)]
    a = Art()
    a.vbands(SKY)
    a.ell(28, 8, 5.2, 5.2, (238, 240, 210))  # lune
    a.ell(30, 7, 4.2, 4.2, SKY[0], pred=lambda x, y: True)
    for x, y in ((6, 5), (12, 10), (19, 4), (3, 16), (33, 18), (16, 15), (9, 21), (25, 13)):
        a.set(x, y, (188, 196, 236))         # étoiles

    # colline sombre
    for x in range(W):
        h = 19 - 4.5 * math.sin((x + 3) * 0.11) - 1.6 * math.sin(x * 0.45)
        for y in range(int(round(h)), H):
            a.set(x, y, ramp(HILL, 0.15 + (y - h) / 34))
        a.set(x, int(round(h)), (52, 66, 54))

    # entrée en arche, halo chaud qui déborde sur la pente
    for y in range(H):
        for x in range(W):
            d = math.hypot((x - 18) / 13.0, (y - 32) / 13.0)
            if d < 1.0 and y >= 20:
                a.set(x, y, mix(a.get(x, y), GLOW[3], (1 - d) * 0.75))
    for y in range(H):
        for x in range(W):
            u, v = (x - 18) / 7.5, (y - 32) / 10.0
            if (v < 0 and u * u + v * v <= 1.0) or (0 <= v and abs(u) <= 1.0 and y <= 41):
                d = math.hypot((x - 18) / 7.5, (y - 34) / 10.5)
                a.set(x, y, ramp(GLOW, 0.15 + d * 0.9))
    a.rim(set(GLOW), (16, 22, 19))

    # fruits sur la pente, éclairés par la lueur de l'entrée
    ball(a, 8, 34, 3.0, (176, 44, 56), (238, 130, 110), (92, 22, 28), (30, 24, 22))
    ball(a, 29, 36, 2.8, (188, 132, 36), (244, 206, 108), (104, 70, 14), (32, 26, 20))
    for x, y in ((13, 27), (24, 26), (18, 23)):
        a.set(x, y, (150, 108, 54))          # éclats de lumière sur l'herbe
    return a


# Déclinaisons de la grotte B avec de vrais fruits (gid = index dans gfx/fruits.png).
# (gid, x, y, hauteur en px)
B_FRUITS = {
    'b1': [(0, 13, 25, 15), (10, 26, 30, 13)],                  # pomme + banane
    'b2': [(85, 12, 25, 15), (16, 26, 29, 14), (79, 32, 20, 9)],  # fraise + raisin + citron
    'b3': [(34, 14, 25, 15), (86, 26, 31, 12), (52, 6, 31, 10)],  # orange + prune + melon
}

VARIANTS = [
    ('a', 'Bouche de grotte', art_a),
    ('b', 'Stalactites', art_b),
    ('b0', 'Stalactites — grotte seule', lambda: art_b([])),
    ('b1', 'Stalactites — pomme + banane', lambda: art_b(B_FRUITS['b1'])),
    ('b2', 'Stalactites — fraise + raisin', lambda: art_b(B_FRUITS['b2'])),
    ('b3', 'Stalactites — orange + prune', lambda: art_b(B_FRUITS['b3'])),
    ('c', 'Cristaux', art_c),
    ('d', "Vue de l'interieur", art_d),
    ('e', 'Cascade de fruits', art_e),
    ('f', 'Clair de lune', art_f),
]

if __name__ == '__main__':
    out = os.environ.get('OUT', '.')
    os.makedirs(out, exist_ok=True)
    for key, _label, fn in VARIANTS:
        fn().image().save(os.path.join(out, f'grotto_{key}.png'))
    print('ok', out)
