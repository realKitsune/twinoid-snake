#!/usr/bin/env python3
"""Propositions d'illustration pour la carte DISCO (idx 136, mojo -1), 37x43.

Spec Motion Twin (docs/data.ods, feuille « cards », ligne 157) :
« Le serpent et la piste clignotent en couleur. »

Mêmes contraintes que les 131 illustrations existantes : palette restreinte, ombrages
en paliers francs, sujet centré, blanc pur interdit (couleur-clé de transparence).
Les verts du serpent sont ceux de gfx/palette.png (snake_0/1/2).
"""
import math
import os

from grotto_art import H, W, Art, mix, ramp

# palette disco : les six teintes qui reviennent, en clair / moyen / sombre
NEON = [
    ((255, 140, 220), (232, 60, 172), (128, 20, 92)),      # magenta
    ((150, 236, 252), (56, 190, 224), (18, 96, 130)),      # cyan
    ((252, 236, 128), (240, 198, 40), (140, 106, 10)),     # jaune
    ((172, 250, 148), (86, 208, 88), (30, 116, 44)),       # vert
    ((196, 168, 252), (140, 96, 232), (68, 38, 140)),      # violet
    ((252, 176, 128), (238, 118, 44), (136, 56, 12)),      # orange
]
SNAKE = [(26, 203, 42), (2, 146, 15), (1, 96, 13)]         # snake_0/1/2 du jeu
DARK = [(28, 22, 46), (20, 16, 34), (12, 10, 22), (7, 6, 14)]


def qmix(a_col, b_col, t, steps=4):
    """Mélange à coefficient quantifié. Un mélange continu fabrique des centaines de
    teintes voisines : hors style (les cartes sorties tiennent en 5 à 46 couleurs) et
    la quantification a posteriori affame les couleurs qui comptent."""
    return mix(a_col, b_col, round(max(0.0, min(1.0, t)) * steps) / steps)


def night(a, top=(46, 34, 76), bot=(10, 8, 20)):
    """Fond de salle : dégradé sombre en quatre paliers francs."""
    for y in range(H):
        a.rect(0, y, W - 1, y, qmix(top, bot, y / (H - 1), 3))


def wedge(a, cx, cy, ang, half, length, col, coef=0.45, hard=False):
    """Faisceau conique. `hard` = bords francs (lumière de scène), sinon dégradé doux."""
    for y in range(H):
        for x in range(W):
            dx, dy = x - cx, y - cy
            d = math.hypot(dx, dy)
            if d < 0.5 or d > length:
                continue
            da = abs((math.atan2(dy, dx) - ang + math.pi) % (2 * math.pi) - math.pi)
            if da > half:
                continue
            if hard:
                k = coef * (1 - (d / length) ** 2 * 0.55)
            else:
                k = coef * (1 - da / half) * (1 - d / length) ** 0.6
            a.set(x, y, qmix(a.get(x, y), col, k, 3))


def mirror_ball(a, cx, cy, r, hang_to=None):
    """Boule à facettes : grille de facettes, éclairée en haut à gauche."""
    if hang_to is not None:
        for y in range(hang_to, int(cy - r) + 1):
            a.set(cx, y, (120, 124, 140))
            a.set(cx + 1, y, (64, 66, 80))
    FAC = [(224, 244, 252), (168, 210, 236), (110, 156, 196), (64, 100, 144), (34, 58, 96)]
    for y in range(H):
        for x in range(W):
            d = math.hypot(x - cx, y - cy)
            if d > r + 0.85:
                continue
            if d > r:
                a.set(x, y, (18, 26, 48))
                continue
            # facette = cellule de 3 px ; la lumière vient du haut-gauche
            fx, fy = int((x - cx + r) // 3), int((y - cy + r) // 3)
            lit = ((cx - x) + (cy - y)) / (2.4 * r) + 0.5
            lit += 0.22 * (((fx * 7 + fy * 5) % 3) - 1)      # scintillement des facettes
            a.set(x, y, ramp(FAC, 1 - lit))
    # deux facettes qui accrochent la lumière
    for ox, oy in ((-r * 0.45, -r * 0.5), (r * 0.15, -r * 0.15)):
        for dx in range(2):
            for dy in range(2):
                a.set(round(cx + ox) + dx, round(cy + oy) + dy, (240, 250, 254))


def dance_floor(a, bands, vx=18):
    """Damier en perspective. `bands` = [(y_haut, y_bas, largeur_de_case), ...] du fond
    vers l'avant. Les séparations verticales rayonnent depuis le point de fuite `vx`,
    donc les colonnes s'écartent en approchant : c'est ça qui donne la profondeur.
    Bandes explicites plutôt que calculées : à 37 px, une vraie perspective continue
    produit des cases d'1 px près de l'horizon, illisibles."""
    for i, (ya, yb, span) in enumerate(bands):
        depth = i / max(1, len(bands) - 1)
        for y in range(max(0, ya), min(H, yb + 1)):
            for x in range(W):
                col = math.floor((x - vx) / span + 0.5)
                c = NEON[(i * 3 + col) % len(NEON)]
                # trois tons fixes : le fond de piste sombre, le premier plan éclatant
                a.set(x, y, c[2] if depth < 0.34 else (c[1] if depth < 0.7 else c[0]))
        for x in range(W):                                # joint sombre entre deux rangées
            a.set(x, ya, qmix(a.get(x, ya), (14, 10, 26), 0.6, 2))


def sparkles(a, pts, col=(250, 252, 240)):
    for x, y in pts:
        a.set(x, y, col)


# --------------------------------------------------------------------------- 1
def art_ball():
    """Gros plan sur la boule à facettes, faisceaux colorés tout autour."""
    a = Art()
    night(a, (52, 34, 84), (10, 8, 20))
    cx, cy, r = 18, 20, 10.5
    # angles choisis à l'écart de la verticale : un faisceau vertical se confondrait
    # avec la tige de suspension et lirait comme un poteau planté derrière la boule
    for i, ang in enumerate((2.75, 3.45, 4.15, 5.55, 0.35, 1.05)):
        wedge(a, cx, cy, ang, 0.26, 30, NEON[i % len(NEON)][0], 0.55)
    mirror_ball(a, cx, cy, r, hang_to=0)
    for x in range(W):                                    # sol en contre-bas
        a.rect(x, 37, x, H - 1, (18, 13, 32))
    for i in range(6):                                    # halos de lumière au sol
        c = NEON[i][1]
        px = 4 + i * 6
        for y in range(37, H):
            for x in range(W):
                d = math.hypot((x - px) / 4.2, (y - 41) / 3.2)
                if d < 1:
                    a.set(x, y, qmix(a.get(x, y), c, 0.55 * (1 - d), 3))
    sparkles(a, ((5, 8), (31, 11), (9, 33), (28, 31), (33, 22), (3, 24)))
    return a


# --------------------------------------------------------------------------- 2
def art_floor():
    """La piste elle-même : damier fuyant, exactement ce que fait l'effet en jeu."""
    a = Art()
    night(a, (44, 30, 74), (16, 12, 32))
    dance_floor(a, [(16, 18, 2.6), (19, 22, 3.8), (23, 27, 5.4), (28, 34, 7.6), (35, 42, 11.0)])
    for i, ang in enumerate((1.9, 2.4, 1.2, 0.75)):       # faisceaux venant du plafond
        wedge(a, 4 + i * 10, 0, ang, 0.24, 22, NEON[(i * 2) % len(NEON)][0], 0.5)
    mirror_ball(a, 18, 7, 4.5, hang_to=0)
    sparkles(a, ((7, 12), (29, 11), (13, 4), (24, 5)))
    return a


# --------------------------------------------------------------------------- 3
def art_snake():
    """Le serpent en S sous deux projecteurs, le corps qui vire de couleur."""
    a = Art()
    night(a, (38, 26, 66), (12, 10, 26))
    wedge(a, 2, 0, 0.95, 0.26, 44, NEON[0][0], 0.55)
    wedge(a, 34, 0, 2.2, 0.26, 44, NEON[1][0], 0.55)
    for x in range(W):                                    # plancher
        a.rect(x, 36, x, H - 1, (22, 16, 40))

    # corps en S vertical, quatre tronçons franchement colorés : c'est la couleur qui
    # doit lire, pas le vert — le serpent est censé « clignoter en couleur »
    pts = []
    for i in range(160):
        t = i / 159
        # 1,2 période sur la hauteur : en dessous on obtient un simple arc de cercle
        pts.append((18 + 10.0 * math.sin(t * 7.6 + 1.7), 37 - t * 29))
    for i, (px, py) in enumerate(pts):
        seg = int(i / len(pts) * 4)
        tint = NEON[(seg * 2) % len(NEON)]
        # ombrage en tube : liseré clair sur le dessus, ventre sombre. Éclairer aussi le
        # flanc gauche noyait le corps dans un aplat clair sur toute la diagonale.
        for dy in range(-3, 4):
            for dx in range(-3, 4):
                if dx * dx + dy * dy > 9:
                    continue
                a.set(px + dx, py + dy,
                      tint[0] if dy <= -2 else (tint[2] if dy >= 2 else tint[1]))
    hx, hy = pts[-1]
    for dy in range(-4, 5):                               # tête verte, elle reste le serpent
        for dx in range(-4, 5):
            d2 = dx * dx + dy * dy
            if d2 <= 12:
                a.set(hx + dx, hy + dy,
                      SNAKE[0] if dy <= -2 else (SNAKE[2] if d2 > 8 else SNAKE[1]))
    a.set(hx - 1, hy - 1, (16, 12, 20))
    a.set(hx + 2, hy - 1, (16, 12, 20))
    sparkles(a, ((6, 7), (30, 5), (4, 20), (33, 26), (8, 33)))
    return a


# --------------------------------------------------------------------------- 4
def art_club():
    """Plan large : la boule au plafond, la piste en dessous, la salle entre les deux."""
    a = Art()
    night(a, (40, 28, 70), (18, 14, 36))
    dance_floor(a, [(26, 28, 3.4), (29, 32, 5.0), (33, 37, 7.4), (38, 42, 11.0)])
    for i, ang in enumerate((1.35, 1.8, 2.35)):
        wedge(a, 18, 11, ang, 0.30, 34, NEON[i * 2][0], 0.55)
    for i, ang in enumerate((4.2, 5.1)):
        wedge(a, 18, 11, ang, 0.26, 20, NEON[i * 2 + 1][0], 0.45)
    mirror_ball(a, 18, 11, 6.5, hang_to=0)
    for x in range(W):                                    # ligne d'horizon = bord de piste
        a.set(x, 25, (10, 8, 20))
        a.set(x, 26, qmix(a.get(x, 26), (250, 246, 220), 0.35, 2))
    sparkles(a, ((5, 6), (31, 8), (9, 18), (27, 17), (2, 14), (34, 20)))
    return a


# --------------------------------------------------------------------------- 5
def art_beams():
    """Rien que la lumière : six faisceaux croisés sur le noir, comme un stroboscope."""
    a = Art()
    for y in range(H):
        for x in range(W):
            d = math.hypot((x - 18) / 22.0, (y - 20) / 24.0)
            a.set(x, y, ramp(DARK, d))
    # bords francs : un dégradé angulaire donne une bouillie de traînées à cette taille
    for i in range(6):
        wedge(a, 18, 3, 0.95 + i * 0.25, 0.085, 46, NEON[i][1], 0.9, hard=True)
    for i in range(6):
        wedge(a, 18, 3, 0.95 + i * 0.25, 0.030, 46, NEON[i][0], 1.0, hard=True)
    for x in range(W):                                    # piste éclairée en contre-bas
        a.rect(x, 39, x, H - 1, (16, 12, 30))
    for i in range(6):
        px = 3 + i * 6
        for y in range(39, H):
            for x in range(W):
                d = math.hypot((x - px) / 3.6, (y - 42) / 3.4)
                if d < 1:
                    a.set(x, y, qmix(a.get(x, y), NEON[i][1], 0.6 * (1 - d), 3))
    a.ell(18, 2, 5.5, 4.5, (252, 250, 226))               # projecteur au plafond
    a.ell(18, 1, 4.0, 3.2, (254, 254, 250))
    sparkles(a, ((6, 12), (30, 15), (11, 26), (25, 30), (34, 33), (3, 34)))
    return a


VARIANTS = [
    ('d1', 'Boule a facettes', art_ball),
    ('d2', 'Piste de danse', art_floor),
    ('d3', 'Serpent sous les projos', art_snake),
    ('d4', 'Le club en plan large', art_club),
    ('d5', 'Faisceaux croises', art_beams),
]

if __name__ == '__main__':
    out = os.environ.get('OUT', '.')
    os.makedirs(out, exist_ok=True)
    for key, _label, fn in VARIANTS:
        fn().image().save(os.path.join(out, f'disco_{key}.png'))
    print('ok', out)
