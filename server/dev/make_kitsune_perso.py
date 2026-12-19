#!/usr/bin/env python3
"""Dessine Kitsune, le personnage de la section du même nom sur la page Bonus.

Même gabarit que Serpentin, Loterine et Mephistouf (img/ui_col_perso{0,1,2}.png) :
buste de 104x125 en RGBA, ancré en bas à droite du module, avec l'ombre portée décalée
vers la droite. Buste seulement — tête, col de fourrure et épaules.

Tête en trois-quarts tournée vers la gauche, comme Serpentin dans la Boutique : le museau
part vers la gauche, la masse du crâne se décale à droite, et l'oeil et l'oreille du
fond sont plus petits et plus près du bord.

Produit aussi une icône 36x36 pour le menu latéral, réduite depuis la tête : moyenne de
zone puis recalage de chaque couleur sur la palette d'origine, sinon le plus proche
voisin décime le tramé (même écueil que les fruits de la carte Grotte).
"""
import math
import os

from PIL import Image

W, H = 104, 125
OUT_BUST = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../web/img/ui_col_perso_kitsune.png')
OUT_ICON = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../web/img/ui_col_icon_kitsune.png')

# palette : roux du renard, crème du poitrail, vert du jeu pour le vêtement
FUR = [(246, 176, 106), (232, 134, 52), (198, 92, 28), (150, 62, 18), (104, 42, 14)]
CREAM = [(252, 246, 232), (236, 224, 200), (206, 188, 156), (162, 142, 112)]
DARK = (58, 30, 16)
NOSE = [(70, 44, 40), (40, 22, 20), (24, 12, 12)]
EYE = [(150, 236, 96), (86, 196, 58), (44, 130, 32)]
PUPIL = (26, 16, 14)
GLINT = (250, 254, 240)
TUNIC = [(96, 200, 44), (66, 158, 22), (44, 118, 10), (28, 82, 4)]
SHADOW = (74, 122, 22, 110)      # ombre portée, comme les autres bustes


class Canvas:
    def __init__(self):
        self.px = [[None] * W for _ in range(H)]

    def set(self, x, y, c):
        x, y = int(x), int(y)
        if 0 <= x < W and 0 <= y < H:
            self.px[y][x] = c

    def get(self, x, y):
        x, y = int(x), int(y)
        return self.px[y][x] if 0 <= x < W and 0 <= y < H else None

    def blob(self, pred, shade):
        """Remplit tous les pixels vérifiant `pred`, la couleur venant de `shade(x,y)`."""
        for y in range(H):
            for x in range(W):
                if pred(x, y):
                    self.set(x, y, shade(x, y))

    def poly(self, pts, col):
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
                    self.set(x, y, col if not callable(col) else col(x, y))

    def outline(self, col):
        """Cerne d'1 px autour de la silhouette."""
        todo = []
        for y in range(H):
            for x in range(W):
                if self.px[y][x] is not None:
                    continue
                if any(self.get(x + dx, y + dy) is not None
                       for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1))):
                    todo.append((x, y))
        for x, y in todo:
            self.set(x, y, col)

    def image(self):
        im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        d = im.load()
        for y in range(H):
            for x in range(W):
                c = self.px[y][x]
                if c is not None:
                    d[x, y] = c if len(c) == 4 else c + (255,)
        return im


def ramp(cols, t):
    return cols[max(0, min(len(cols) - 1, int(t * len(cols))))]


# ---------------------------------------------------------------- silhouettes
# La tête est une union d'ellipses — crâne, chanfrein, museau, bajoue — plutôt qu'un
# coin qui se rétrécit : la version en coin donnait un menton en pointe et des arêtes
# droites, très loin des bustes existants.
# Vue de trois-quarts vers la gauche : tout est construit autour de cet axe.
SKULL = (62, 50, 27, 26)         # masse du crâne, décalée à droite par la rotation
BRIDGE = (50, 62, 19, 14)        # chanfrein, entre le crâne et le museau
MUZZLE = (34, 71, 20, 12)        # museau, en saillie vers la gauche
CHEEK = (82, 58, 10, 16)         # bajoue du côté proche
NOSE_TIP = (20, 68)
NEAR, FAR = 68, 45               # abscisses de l'oeil proche et de l'oeil du fond
NECK_X, NECK_Y0, NECK_Y1, NECK_HW = 58, 86, 100, 15


def ell(x, y, e):
    cx, cy, rx, ry = e
    return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1.0


def in_head(x, y):
    return (ell(x, y, SKULL) or ell(x, y, BRIDGE) or ell(x, y, MUZZLE)
            or ell(x, y, CHEEK))


def in_neck(x, y):
    """Cou évasé vers les épaules : en rectangle il se voyait comme un bloc rapporté."""
    if not (NECK_Y0 <= y <= NECK_Y1):
        return False
    hw = NECK_HW + (y - NECK_Y0) * 0.45
    return abs(x - NECK_X) <= hw


# oreille du fond (gauche, plus petite) et oreille proche (droite)
EARS = {-1: ((44, 34), (30, 8), (62, 24)), 1: ((76, 34), (98, 4), (58, 22))}


def in_ear(x, y, side):
    a, b, c = EARS[side]
    def sign(p, q, r):
        return (p[0] - r[0]) * (q[1] - r[1]) - (q[0] - r[0]) * (p[1] - r[1])
    d1, d2, d3 = sign((x, y), a, b), sign((x, y), b, c), sign((x, y), c, a)
    neg = (d1 < 0) or (d2 < 0) or (d3 < 0)
    pos = (d1 > 0) or (d2 > 0) or (d3 > 0)
    return not (neg and pos)


def in_bust(x, y):
    """Épaules : haut arrondi, puis évasement jusqu'au bas de l'image."""
    if y < 94:
        return False
    t = (y - 94) / (H - 1 - 94)
    hw = 20 + t * 32
    top = 94 + 10 * (abs(x - 52) / 52.0) ** 1.6      # épaules qui retombent
    return abs(x - 52) <= hw and y >= top


def build():
    c = Canvas()

    # --- épaules
    c.blob(in_bust, lambda x, y: ramp(TUNIC, 0.12 + abs(x - 42) / 100 + (y - 94) / 140))
    # --- col de fourrure : une collerette crème par-dessus le haut des épaules
    c.blob(lambda x, y: (in_bust(x, y) or in_neck(x, y))
           and ((x - 54) ** 2 / 2100 + (y - 96) ** 2 / 640) < 1 and y > 92,
           lambda x, y: ramp(CREAM, 0.10 + abs(x - 48) / 74 + max(0, y - 96) / 34))
    # --- cou, sous la tête
    c.blob(in_neck, lambda x, y: ramp(FUR, 0.62 + abs(x - NECK_X) / 44))

    # --- oreilles (avant la tête : la tête recouvre leur base)
    for side in (-1, 1):
        c.blob(lambda x, y, s=side: in_ear(x, y, s),
               lambda x, y, s=side: ramp(
                   FUR, (0.50 if s < 0 else 0.30) + (40 - y) / 150))
    for side, inner in ((-1, (44, 22, 6, 11)), (1, (76, 20, 8, 13))):
        c.blob(lambda x, y, s=side, e=inner: in_ear(x, y, s) and ell(x, y, e),
               lambda x, y, s=side: ramp(CREAM, (0.45 if s < 0 else 0.22) + (y - 8) / 60))

    # --- tête : lumière en haut-gauche, le côté du fond reste plus sombre
    c.blob(in_head, lambda x, y: ramp(
        FUR, 0.14 + math.hypot((x - 40) / 52.0, (y - 40) / 54.0) * 0.72))
    c.blob(lambda x, y: in_head(x, y) and ell(x, y, (56, 40, 20, 13)),
           lambda x, y: ramp(FUR, 0.05 + (y - 28) / 90))          # front éclairé
    c.blob(lambda x, y: in_head(x, y) and y > 84,
           lambda x, y: ramp(FUR, 0.58 + (y - 84) / 42))          # dessous d'ombre

    # --- museau crème, joue crème du côté proche
    c.blob(lambda x, y: in_head(x, y) and (ell(x, y, MUZZLE) or ell(x, y, (44, 74, 16, 11))),
           lambda x, y: ramp(CREAM, 0.05 + abs(y - 72) / 40 + max(0, x - 34) / 70))
    # tache de joue, accrochée à la mâchoire : détachée elle flottait sur le roux
    c.blob(lambda x, y: in_head(x, y) and ell(x, y, (76, 72, 9, 8)),
           lambda x, y: ramp(CREAM, 0.30 + abs(y - 72) / 26))

    # --- truffe, à la pointe du museau
    nx, ny = NOSE_TIP
    c.poly([(nx - 3, ny - 4), (nx + 9, ny - 6), (nx + 10, ny + 3), (nx + 2, ny + 5),
            (nx - 3, ny + 1)], NOSE[1])
    c.poly([(nx - 1, ny - 3), (nx + 5, ny - 4), (nx + 5, ny), (nx, ny + 1)], NOSE[0])
    for i in range(14):                                 # ligne de bouche vers l'arrière
        c.set(nx + 4 + i, ny + 8 + i // 4, NOSE[2])

    # --- yeux : le proche plus grand, celui du fond réduit et plus près du bord
    for ex, k in ((NEAR, 1.0), (FAR, 0.72)):
        ey = 48 if ex == NEAR else 50
        c.blob(lambda x, y, ex=ex, k=k, ey=ey:
               ((x - ex) ** 2 / (42 * k * k) + (y - ey) ** 2 / (20 * k * k)) < 1,
               lambda x, y: EYE[1])
        c.blob(lambda x, y, ex=ex, k=k, ey=ey:
               ((x - ex) ** 2 / (30 * k * k) + (y - ey) ** 2 / (14 * k * k)) < 1,
               lambda x, y: EYE[0])
        c.blob(lambda x, y, ex=ex, k=k, ey=ey:
               ((x - ex + 1.5) ** 2 / (6 * k * k) + (y - ey) ** 2 / (12 * k * k)) < 1,
               lambda x, y: PUPIL)
        c.set(round(ex - 3 * k), ey - 2, GLINT)
        c.set(round(ex - 2 * k), ey - 2, GLINT)
        w = round(7 * k)
        for x in range(ex - w, ex + w + 1):             # trait de paupière
            c.set(x, ey - 4 - abs(x - ex) // 4, DARK)

    # --- sourcils roux foncés, ils donnent l'expression
    for ex, k in ((NEAR, 1.0), (FAR, 0.72)):
        ey = 48 if ex == NEAR else 50
        n = round(8 * k)
        for i in range(n):
            c.set(ex - n // 2 + i, ey - 8 - round((i - n / 2) * 0.35), FUR[3])

    c.outline(DARK)

    # --- ombre portée, décalée comme sur les autres bustes
    base = [[c.px[y][x] for x in range(W)] for y in range(H)]
    for y in range(H):
        for x in range(W):
            if base[y][x] is None and c.px[y][x] is None:
                sx, sy = x - 4, y - 4
                if 0 <= sx < W and 0 <= sy < H and base[sy][sx] is not None:
                    c.set(x, y, SHADOW)
    return c


def shrink(im, size):
    """Réduction par moyenne de zone, puis recalage sur la palette d'origine."""
    pal = sorted({im.getpixel((x, y))[:3] for y in range(im.height)
                  for x in range(im.width) if im.getpixel((x, y))[3] > 200})
    rgb = im.convert('RGB').resize(size, Image.BOX)
    alpha = im.getchannel('A').resize(size, Image.BOX)
    out = Image.new('RGBA', size, (0, 0, 0, 0))
    d = out.load()
    for y in range(size[1]):
        for x in range(size[0]):
            if alpha.getpixel((x, y)) < 120:
                continue
            cc = rgb.getpixel((x, y))
            best = min(pal, key=lambda p: sum((p[i] - cc[i]) ** 2 for i in range(3)))
            d[x, y] = best + (255,)
    return out


if __name__ == '__main__':
    bust = build().image()
    bust.save(OUT_BUST)
    # icône : la tête seule, cadrée puis réduite
    head = bust.crop((6, 0, 98, 92))
    shrink(head, (36, 36)).save(OUT_ICON)
    print(f'{OUT_BUST} ({bust.size[0]}x{bust.size[1]})')
    print(f'{OUT_ICON} (36x36)')
