#!/usr/bin/env python3
"""Installe une illustration retenue dans les assets du jeu.

Écrit la tuile dans gfx/arts.png (source de vérité, tuiles 37x43, 10 colonnes) puis
dans img/cards/card_<idx>.gif. Régénérer ensuite les vignettes avec
build_card_thumbs.py — la carte reste `released: false` dans cards_final.json, donc
hors des tirages ; elle n'apparaît en couleur dans l'écran d'administration que si son
index figure dans ART_READY (cf. build_card_thumbs.py).

    python3 install_card_art.py grotto_art b0 137
    python3 install_card_art.py disco_art  d4 136
"""
import importlib
import os
import shutil
import sys

from PIL import Image

SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../web')
HERE = os.path.dirname(os.path.abspath(__file__))

if len(sys.argv) < 4:
    sys.exit(__doc__)
module, key, idx = sys.argv[1], sys.argv[2], int(sys.argv[3])

sys.path.insert(0, HERE)
VARIANTS = importlib.import_module(module).VARIANTS
fn = dict((k, f) for k, _l, f in VARIANTS).get(key)
if fn is None:
    sys.exit(f'variante inconnue : {key} (dispo : {", ".join(k for k, _, _ in VARIANTS)})')

art = fn().image().convert('RGB')
assert art.size == (37, 43), art.size
assert not any(p == (255, 255, 255) for p in art.getdata()), \
    'le blanc pur est la couleur-clé de transparence du moteur'

gif = f'{SITE}/img/cards/card_{idx}.gif'
for path in (f'{SITE}/gfx/arts.png', gif):
    if not os.path.exists(path + '.orig'):
        shutil.copyfile(path, path + '.orig')      # sauvegarde du placeholder d'origine

atlas = Image.open(f'{SITE}/gfx/arts.png').convert('RGB')
atlas.paste(art, ((idx % 10) * 37, (idx // 10) * 43))
atlas.save(f'{SITE}/gfx/arts.png')
art.convert('P', palette=Image.ADAPTIVE, colors=256).save(gif)

print(f'{module}:{key} -> gfx/arts.png (tuile {idx}) + img/cards/card_{idx}.gif')
print('-> lancer build_card_thumbs.py pour régénérer img/cards_full/')
