#!/usr/bin/env python3
"""Fabrique les boutons de menu « BONUS » (img/loc/fr/menu_8_{0,1,2}.gif).

Seule la locale `fr` est produite : c'est la seule que le site charge (cf. buildShell
dans js/site.js).

Le bandeau du site d'origine est composé d'images : le mot est gravé dans le GIF, dans
une police propre au site qui n'est aucune des trois extraites des SWF (nokia, 04b03,
upheavel — toutes vérifiées, aucune ne correspond). Les glyphes sont donc repris tels
quels dans les boutons existants, où O, N, U et S figurent déjà :

    O, N, U  -> TOURNOI (menu_7)      S -> CLASSEMENT (menu_3)

Le B n'apparaît dans aucun libellé du menu : il est dessiné ici, sur la même grille
logique 4x5 doublée en 8x10 que les autres lettres.

La pastille colorée n'est PAS un rectangle : c'est la silhouette du mot dilatée de 2 px
(voisinage carré 5x5), moins les lettres elles-mêmes. Vérifié au pixel près sur ARENE,
FORUM, TOURNOI et CLASSEMENT. C'est pour ça qu'elle présente des trous là où deux
lettres s'écartent : les repeindre en aplat, comme le faisait une première version de ce
script, donnait un cadre baveux. Le contrôle `roundtrip()` reconstruit FORUM depuis son
propre masque et exige l'égalité au pixel près.
"""
import os

from PIL import Image

SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../web')
TPL = 4          # gabarit : le bouton FORUM (pastille de fruit + géométrie)
NEW = 8          # nouvel index de pictogramme
LETTER = (255, 254, 254)     # blanc des lettres — distinct du blanc pur du fond
BG = (255, 255, 255)
BOX = {0: (214, 52, 52), 1: (49, 146, 2), 2: (255, 136, 0)}
GY0 = 4                      # première ligne des lettres, identique sur tous les boutons
GH, GW, PITCH = 10, 8, 10    # hauteur, largeur et pas des glyphes
TEXT_X0 = 20                 # abscisse de la première lettre, reprise de FORUM
MARGIN = 2                   # épaisseur de la pastille autour des lettres

# B dessiné à la main, grille logique 4x5 (chaque cellule = 2x2 px, comme les autres)
B_LOGICAL = ['###.', '#..#', '###.', '#..#', '###.']


def load_mask(path, x, w=GW):
    """Masque d'un glyphe déjà présent dans un bouton."""
    im = Image.open(path).convert('RGB')
    px = im.load()
    return [[px[x + dx, y] == LETTER for dx in range(w)] for y in range(GY0, GY0 + GH)]


def logical_mask(rows):
    out = []
    for r in rows:
        line = [c == '#' for c in r for _ in range(2)]
        out += [line, list(line)]
    return out


def stamp(glyphs, word, positions):
    """Pixels allumés du mot, en coordonnées image."""
    on = set()
    for ch, gx in zip(word, positions):
        for dy, row in enumerate(glyphs[ch]):
            for dx, lit in enumerate(row):
                if lit:
                    on.add((gx + dx, GY0 + dy))
    return on


def dilate(pts, w, h, r=MARGIN):
    out = set()
    for x, y in pts:
        for dy in range(-r, r + 1):
            for dx in range(-r, r + 1):
                if 0 <= x + dx < w and 0 <= y + dy < h:
                    out.add((x + dx, y + dy))
    return out


def icon_last_x(path):
    """Dernière colonne occupée par la pastille de fruit, à gauche du mot."""
    im = Image.open(path).convert('RGB')
    px = im.load()
    last = -1
    for x in range(im.width):
        for y in range(im.height):
            c = px[x, y]
            if c != BG and c != LETTER and c not in BOX.values():
                last = x
    return last


def compose(tpl_path, letters, box_col, icon_x):
    """Fond blanc + pastille de fruit reprise du gabarit + mot et sa pastille."""
    tpl = Image.open(tpl_path).convert('RGB')
    w, h = tpl.size
    tp = tpl.load()
    out = Image.new('RGB', (w, h), BG)
    px = out.load()
    for y in range(h):
        for x in range(icon_x + 1):
            px[x, y] = tp[x, y]
    for x, y in dilate(letters, w, h) - letters:
        px[x, y] = box_col
    for x, y in letters:
        px[x, y] = LETTER
    return out


def glyph_table(d):
    tourn, classe, forum = f'{d}/menu_7_0.gif', f'{d}/menu_3_0.gif', f'{d}/menu_4_0.gif'
    return {
        'O': load_mask(tourn, 66), 'N': load_mask(tourn, 56), 'U': load_mask(tourn, 36),
        'S': load_mask(classe, 58), 'B': logical_mask(B_LOGICAL),
        # uniquement pour le contrôle de non-régression ci-dessous
        'F': load_mask(forum, 20, 6), 'R': load_mask(tourn, 46),
        'M': load_mask(forum, 58, 10),
    }


def roundtrip(d, glyphs):
    """Reconstruit FORUM depuis son propre masque : doit sortir identique au fichier."""
    ref = Image.open(f'{d}/menu_4_0.gif').convert('RGB')
    icon_x = icon_last_x(f'{d}/menu_4_0.gif')
    letters = stamp(glyphs, 'FORUM', [20, 28, 38, 48, 58])
    got = compose(f'{d}/menu_4_0.gif', letters, BOX[0], icon_x)
    return list(got.getdata()) == list(ref.getdata())


def build(lang):
    d = f'{SITE}/img/loc/{lang}'
    if not os.path.isdir(d):
        return f'{lang}: dossier absent, ignoré'
    glyphs = glyph_table(d)
    if not roundtrip(d, glyphs):
        return f'{lang}: ABANDON — le gabarit FORUM ne se reconstruit pas à l\'identique'
    letters = stamp(glyphs, 'BONUS', [TEXT_X0 + i * PITCH for i in range(5)])
    icon_x = icon_last_x(f'{d}/menu_{TPL}_0.gif')
    for state, col in BOX.items():
        compose(f'{d}/menu_{TPL}_{state}.gif', letters, col, icon_x) \
            .convert('P', palette=Image.ADAPTIVE, colors=16) \
            .save(f'{d}/menu_{NEW}_{state}.gif')
    return f'{lang}: menu_{NEW}_0/1/2.gif écrits (FORUM reconstruit à l\'identique)'


if __name__ == '__main__':
    print(build('fr'))
