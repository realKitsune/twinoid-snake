// Rendu des polices du jeu d'origine (04b03, nokia, upheavel), extraites des SWF
// sous forme d'atlas bitmap. Ce sont des polices pixel : elles sont blittées telles
// quelles, sans lissage, et teintées à la volée.
const cache = new Map();

export class BitmapFont {
  constructor(img, meta) {
    this.img = img;
    this.height = meta.height;
    this.glyphs = meta.glyphs;
    this._tints = new Map();
  }

  static async load(name) {
    if (cache.has(name)) return cache.get(name);
    const p = (async () => {
      const [img, meta] = await Promise.all([
        new Promise((res, rej) => {
          const im = new Image();
          im.onload = () => res(im);
          im.onerror = rej;
          im.src = `font/${name}.png`;
        }),
        fetch(`font/${name}.json`).then(r => r.json()),
      ]);
      return new BitmapFont(img, meta);
    })();
    cache.set(name, p);
    return p;
  }

  // atlas recoloré, mis en cache par couleur
  tinted(color) {
    if (this._tints.has(color)) return this._tints.get(color);
    const c = document.createElement('canvas');
    c.width = this.img.width;
    c.height = this.img.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(this.img, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = `#${(color >>> 0).toString(16).padStart(6, '0')}`;
    ctx.fillRect(0, 0, c.width, c.height);
    this._tints.set(color, c);
    return c;
  }

  measure(text) {
    let w = 0;
    for (const ch of String(text)) {
      const g = this.glyphs[ch];
      w += (g ? g.adv : 2) + 1;
    }
    return w;
  }

  // x,y = coin haut-gauche du bloc de texte ; align -1 gauche, 0 centre, 1 droite
  draw(ctx, text, x, y, color = 0xFFFFFF, align = -1) {
    const src = this.tinted(color);
    let cx = x;
    if (align === 0) cx = x - this.measure(text) / 2;
    else if (align === 1) cx = x - this.measure(text);
    cx = Math.round(cx);
    for (const ch of String(text)) {
      const g = this.glyphs[ch];
      if (g && !g.blank) {
        ctx.drawImage(src, g.x, g.y, g.w, g.h, cx, Math.round(y + g.y), g.w, g.h);
      }
      cx += (g ? g.adv : 2) + 1;
    }
  }

  /* Équivalent de flash.filters.GlowFilter(col, 1, r, r, 100) : à `strength` 100 le
     halo sature, c'est un contour plein de `r` px, pas un dégradé. On le rend en
     répétant le texte sur les décalages d'un disque de rayon `r`, puis le texte par
     dessus. */
  drawGlow(ctx, text, x, y, color, align, glowColor, r = 2) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if ((dx || dy) && dx * dx + dy * dy <= r * r) {
          this.draw(ctx, text, x + dx, y + dy, glowColor, align);
        }
      }
    }
    this.draw(ctx, text, x, y, color, align);
  }
}

export async function loadFonts() {
  const [f04b03, nokia, upheavel] = await Promise.all([
    BitmapFont.load('04b03'), BitmapFont.load('nokia'), BitmapFont.load('upheavel'),
  ]);
  return { f04b03, nokia, upheavel };
}
