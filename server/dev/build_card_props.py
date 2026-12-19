#!/usr/bin/env python3
"""Publie des propositions d'illustration dans img/cards_prop/.

Pour chaque variante : l'illustration nue (37x43) et la vignette de carte montée
(43x62) avec le cadre, le nom et le coût en mojo — même géométrie que
build_card_thumbs.py, pour juger le rendu réel dans l'écran d'administration.

    python3 build_card_props.py grotto_art Grotte 1
    python3 build_card_props.py disco_art  Disco -1
"""
import importlib
import json
import os
import sys

from PIL import Image

SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../web')
TOOLS = os.path.dirname(os.path.abspath(__file__))          # dev/ : les modules voisins
ROOT = os.path.dirname(TOOLS)                                    # racine du serveur : polices
OUT = f'{SITE}/img/cards_prop'
W, H = 43, 62
ILLUS_POS = (3, 9)
TEXT_COLOR = (238, 221, 136)
TEXT_SHADOW = (85, 51, 0)
WOOD_CX, WOOD_TOP = 21, 52

module = sys.argv[1] if len(sys.argv) > 1 else 'grotto_art'
NAME = sys.argv[2] if len(sys.argv) > 2 else 'Grotte'
MOJO = sys.argv[3] if len(sys.argv) > 3 else '1'

sys.path.insert(0, TOOLS)
VARIANTS = importlib.import_module(module).VARIANTS

FONT_IMG = Image.open(f'{ROOT}/font_04b03.png').convert('RGBA')
GLYPHS = json.load(open(f'{ROOT}/font_04b03.json'))['glyphs']


def make_transp(im):
    im = im.copy()
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            if px[x, y][:3] == (255, 255, 255):
                px[x, y] = (0, 0, 0, 0)
    return im


FACE = make_transp(Image.open(f'{SITE}/gfx/main.png').convert('RGBA').crop((43, 0, 86, 62)))


def text_width(s):
    return sum((GLYPHS[c]['adv'] + 1) if c in GLYPHS else 3 for c in s)


def draw_text(dst, s, x, y, color, shadow=None):
    if shadow:
        for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            draw_text(dst, s, x + dx, y + dy, shadow)
    cx = x
    for ch in s:
        g = GLYPHS.get(ch)
        if g and not g.get('blank'):
            sp = FONT_IMG.crop((g['x'], g['y'], g['x'] + g['w'], g['y'] + g['h']))
            col = Image.new('RGBA', sp.size, color + (255,))
            col.putalpha(sp.getchannel('A'))
            dst.alpha_composite(col, (int(cx), int(y + g['y'])))
        cx += (g['adv'] if g else 2) + 1


os.makedirs(OUT, exist_ok=True)
for key, label, fn in VARIANTS:
    art = fn().image().convert('RGBA')
    art.save(f'{OUT}/art_{key}.png')

    card = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    card.alpha_composite(make_transp(art), ILLUS_POS)
    card.alpha_composite(FACE, (0, 0))
    draw_text(card, NAME, (W - text_width(NAME)) // 2, 3, TEXT_COLOR, TEXT_SHADOW)
    draw_text(card, MOJO, WOOD_CX - text_width(MOJO) // 2, WOOD_TOP, TEXT_COLOR, TEXT_SHADOW)
    card.save(f'{OUT}/card_{key}.png')
    print(f'{key} — {label}')

print(f'-> {OUT}')
