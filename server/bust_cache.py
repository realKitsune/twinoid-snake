#!/usr/bin/env python3
"""Publication du client Snake sous des URL versionnées (CSS + JS).

Cloudflare sert le statique avec `max-age=14400` : un fichier remplacé sur place
reste jusqu'à 4 h dans le cache des navigateurs, même après Ctrl+Shift+R. On publie
donc sous des chemins versionnés, comme intrusion-server et fever-server :

    js/            sources (servent aussi aux tests Node)
    js-<version>/  copie publiée, référencée par les pages
    css/site.css   source
    css/site-<version>.css  copie publiée

La version est le sha1 (8 caractères) du contenu de css/site.css et de tous les .js,
neutralisé des références de version pour rester stable d'une publication à l'autre.

    python3 bust_cache.py            publie une nouvelle version
    python3 bust_cache.py --check    affiche la version calculée
    python3 bust_cache.py --clean    remet les pages sur js/ + css/site.css
"""
import hashlib, os, re, shutil, sys

SITE = os.environ.get('WEB_ROOT') or os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'web')
CSS_SRC = os.path.join(SITE, 'css', 'site.css')
JS_SRC = os.path.join(SITE, 'js')


def html_pages():
    return sorted(f for f in os.listdir(SITE) if f.endswith('.html'))


def walk_js(root):
    out = []
    for base, _, files in os.walk(root):
        out += [os.path.join(base, f) for f in files if f.endswith('.js')]
    return sorted(out)


def compute_version():
    h = hashlib.sha1()
    paths = [CSS_SRC] + walk_js(JS_SRC) + [os.path.join(SITE, f) for f in html_pages()]
    for p in paths:
        if not os.path.exists(p):
            continue
        with open(p, 'rb') as fh:
            data = fh.read()
        # neutralise les références de version : le hash ne dépend que du contenu réel
        data = re.sub(rb'js-[0-9a-f]{8}/', b'js/', data)
        data = re.sub(rb'site-[0-9a-f]{8}\.css', b'site.css', data)
        h.update(os.path.relpath(p, SITE).encode())
        h.update(data)
    return h.hexdigest()[:8]


def clean(keep=None):
    """Supprime les copies publiées, sauf `keep`."""
    removed = []
    for name in sorted(os.listdir(SITE)):
        if re.fullmatch(r'js-[0-9a-f]{8}', name) and name != f'js-{keep}':
            shutil.rmtree(os.path.join(SITE, name))
            removed.append(name)
    cssdir = os.path.join(SITE, 'css')
    for name in sorted(os.listdir(cssdir)):
        m = re.fullmatch(r'site-([0-9a-f]{8})\.css', name)
        if m and m.group(1) != keep:
            os.remove(os.path.join(cssdir, name))
            removed.append('css/' + name)
    return removed


def rewrite(page, css_ref, js_dir):
    p = os.path.join(SITE, page)
    s = open(p, encoding='utf-8').read()
    orig = s
    s = re.sub(r'css/(?:site|site-[0-9a-f]{8})\.css', css_ref, s)
    s = re.sub(r'(src=")(?:js|js-[0-9a-f]{8})/', rf'\1{js_dir}/', s)
    s = re.sub(r"(from\s+'\./)(?:js|js-[0-9a-f]{8})/", rf"\1{js_dir}/", s)
    s = re.sub(r"(import\('\./)(?:js|js-[0-9a-f]{8})/", rf"\1{js_dir}/", s)
    if s != orig:
        open(p, 'w', encoding='utf-8').write(s)
        return True
    return False


V = compute_version()
if '--check' in sys.argv:
    print(V)
    sys.exit(0)
if '--clean' in sys.argv:
    for name in html_pages():
        rewrite(name, 'css/site.css', 'js')
    print('supprimé :', ', '.join(clean()) or '(rien)')
    sys.exit(0)

jsdir = f'js-{V}'
dst = os.path.join(SITE, jsdir)
if os.path.exists(dst):
    shutil.rmtree(dst)
shutil.copytree(JS_SRC, dst)
shutil.copyfile(CSS_SRC, os.path.join(SITE, 'css', f'site-{V}.css'))

changed = [name for name in html_pages() if rewrite(name, f'css/site-{V}.css', jsdir)]
removed = clean(keep=V)

print('version publiée :', V)
print('publié          :', f'{jsdir}/ + css/site-{V}.css')
print('pages réécrites :', ', '.join(changed) or '(aucune)')
if removed:
    print('anciennes copies supprimées :', ', '.join(removed))
print('Les sources restent dans js/ et css/site.css : relancer ce script après chaque modification.')
