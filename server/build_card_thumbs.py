#!/usr/bin/env python3
"""Compose les vignettes de cartes en reprenant la géométrie exacte de GfxCard.hx.

Cadre (main.png, index "cards" frame 1), repère de la carte 43x62 :
    y 0..8    bandeau doré haut   -> nom de la carte (police 04b03, centré)
    y 9..51   fenêtre transparente -> illustration 37x43 posée en (3, 9)
    y 52..61  bandeau doré bas     -> éclair "multi" à gauche, coût mojo au centre,
                                      pastille de rareté à droite

Positions reprises de GfxCard.genSprite() (repère centré, centre = (21.5, 31)) :
    iconFlash.x = -13, y = HEIGHT*0.5-6  -> centre absolu (8.5, 56)
    mojo field  : x = 3-6, y = HEIGHT*0.5-12 -> texte vers (18.5, 50)
    iconFreq.x  = +13, y = HEIGHT*0.5-7  -> centre absolu (34.5, 55)

Le texte utilise la police 04b03 extraite du SWF d'origine (dev/extract_swf_font.py),
rendue en bitmap : c'est une police pixel, tout rendu vectoriel la déformerait.
"""
import json
import os
from PIL import Image

BASE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../web')
HERE = os.path.dirname(os.path.abspath(__file__))
W, H = 43, 62
ILLUS_POS = (3, 9)
TEXT_COLOR = (238, 221, 136)   # 0xEEDD88 (GfxCard.textColor)
TEXT_SHADOW = (85, 51, 0)      # 0x553300 (GlowFilter du titre)
# zone de bois rainuré du bandeau bas, relevée sur le cadre : x 14..28, y 51..58
WOOD_CX = 21                   # centre horizontal
# rainure sombre relevée sur le cadre : y 52..58 (fond plat) + ombre 59..60, centre ~55,5.
# Le chiffre (offset +1, haut de 5) a son centre en WOOD_TOP+3. WOOD_TOP=52 le centre sur
# y 55 (remonté d'1px vs le 53 précédent, demande utilisateur).
WOOD_TOP = 52
# cartes non sorties dont l'illustration est finalisée (rendues en couleur, cf. plus bas)
ART_READY = {136, 137}                       # 136 = DISCO, 137 = GROTTO

main = Image.open(f'{BASE}/gfx/main.png').convert('RGBA')
arts = Image.open(f'{BASE}/gfx/arts.png').convert('RGBA')

FONT_IMG = Image.open(f'{HERE}/font_04b03.png').convert('RGBA')
FONT = json.load(open(f'{HERE}/font_04b03.json'))
GLYPHS = FONT['glyphs']


def make_transp(im):
    """Le blanc pur est la couleur-clé de transparence (cf. Gfx.makeTransp)."""
    im = im.copy()
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            if px[x, y][:3] == (255, 255, 255):
                px[x, y] = (0, 0, 0, 0)
    return im


FACE = make_transp(main.crop((43, 0, 86, 62)))
FREQ_DOTS = [main.crop((136 + i * 3, 72, 136 + i * 3 + 3, 75)) for i in range(3)]
FREQ_IDX = {'C': 0, 'U': 1, 'R': 2}
ICON_FLASH = make_transp(main.crop((128, 72, 136, 80)))   # "icon_flash" (8x8)


def text_width(s):
    return sum((GLYPHS[c]['adv'] + 1) if c in GLYPHS else 3 for c in s)


def fit(s, maxw):
    while s and text_width(s) > maxw:
        s = s[:-1]
    return s


def draw_text(dst, s, x, y, color, shadow=None):
    """Rend `s` en 04b03. `x`,`y` = coin haut-gauche du bloc de texte."""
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


cards = json.load(open(f'{HERE}/cards_final.json'))
# `build_card_thumbs.py en` : même composition avec les noms anglais (cards_en.json, généré
# depuis snake/js/i18n_cards_en.js) dans img/cards_full_en ; le client choisit le dossier
# selon la langue du site (CARDS_DIR dans data.js).
import sys
LANG = sys.argv[1] if len(sys.argv) > 1 else 'fr'
if LANG == 'en':
    names_en = json.load(open(f'{HERE}/cards_en.json'))
    for c in cards:
        if c['id'] in names_en: c['name'] = names_en[c['id']][0]
outdir = f'{BASE}/img/cards_full' + ('_en' if LANG == 'en' else '')
os.makedirs(outdir, exist_ok=True)

for c in cards:
    idx = c['idx']
    ax, ay = (idx % 10) * 37, (idx // 10) * 43
    illus = make_transp(arts.crop((ax, ay, ax + 37, ay + 43)))

    canvas = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    canvas.alpha_composite(illus, ILLUS_POS)
    canvas.alpha_composite(FACE, (0, 0))

    # nom : bas du bandeau du haut, juste au-dessus de l'illustration.
    # Les glyphes sont décalés de +1 et hauts de 5, donc y=3 les fait finir en y=8.
    name = fit(c['name'] or c['id'], W - 4)
    draw_text(canvas, name, (W - text_width(name)) // 2, 3, TEXT_COLOR, TEXT_SHADOW)

    # éclair "jouable en plusieurs exemplaires", à gauche du bandeau du bas
    if c['multi']:
        canvas.alpha_composite(ICON_FLASH, (4, 52))

    # coût en mojo, centré dans la zone de bois rainuré (x 14..28, y 51..58)
    cost = str(c['mojo'])
    draw_text(canvas, cost, WOOD_CX - text_width(cost) // 2, WOOD_TOP, TEXT_COLOR, TEXT_SHADOW)

    # pastille de rareté, à droite du bandeau du bas
    fi = FREQ_IDX.get(c['freq'])
    if fi is not None:
        canvas.alpha_composite(FREQ_DOTS[fi].convert('RGBA'), (33, 54))

    # Les cartes non sorties passent en gris : ce sont des placeholders vides. Exception
    # pour celles dont l'illustration est finalisée, qu'on veut juger en couleur dans
    # l'écran d'administration — elles restent `released: false`, donc hors des tirages.
    if not c['released'] and idx not in ART_READY:
        canvas = canvas.convert('LA').convert('RGBA')

    canvas.save(f'{outdir}/card_{idx}.png')

print(f'{len(cards)} vignettes écrites dans {outdir}')
