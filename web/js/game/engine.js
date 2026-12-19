// Mini-moteur : display list façon Flash + pix.* de Motion Twin, rendu canvas
// Logique 400x210, rendu 2x (800x420), 40 fps (25 ms)

export const FPS_MS = 25;

// ===== RNG seedé (équivalent mt.Rand) =====
export class Rand {
  constructor(seed = 0) { this.initSeed(seed); }
  initSeed(s) {
    this.s = (s >>> 0) || 1;
  }
  _next() {
    // xorshift32
    let x = this.s;
    x ^= x << 13; x >>>= 0;
    x ^= x >> 17;
    x ^= x << 5; x >>>= 0;
    this.s = x;
    return x;
  }
  rand() { return this._next() / 4294967296; }        // [0,1)
  random(n) { return n <= 0 ? 0 : this._next() % n; } // entier [0,n)
  clone() { const r = new Rand(1); r.s = this.s; return r; }
}

// ===== cos/sin table (Snk.hx) — cos arrondi au centième =====
const COS = new Float32Array(628);
for (let k = 0; k < 628; k++) COS[k] = Math.cos(k * 0.01);
export function scos(n) {
  let k = Math.round(n * 100) % 628;
  if (k < 0) k += 628;
  return COS[k];
}
export function ssin(n) { return scos(1.57 - n); }

export function mm(min, v, max) { return v < min ? min : (v > max ? max : v); }
export function hMod(a, m) {
  while (a > m) a -= m * 2;
  while (a < -m) a += m * 2;
  return a;
}

// ===== Couleurs =====
export function colObj(c) { return { r: (c >> 16) & 0xFF, g: (c >> 8) & 0xFF, b: c & 0xFF }; }
export function objCol(o) {
  return ((mm(0, Math.round(o.r), 255) << 16) | (mm(0, Math.round(o.g), 255) << 8) | mm(0, Math.round(o.b), 255));
}
export function brighten(c, n) {
  const o = colObj(c);
  return objCol({ r: o.r + n, g: o.g + n, b: o.b + n });
}
// Teinte `base` vers la couleur d'arc-en-ciel de teinte `k` (0..1).
// Vient de Snake.hx (queue arc-en-ciel) ; ici parce que cardfx.js s'en sert aussi et
// que snake.js importe déjà cardfx.js — le mettre là-bas ferait un cycle d'import.
export function mixRainbow(base, k) {
  const hue = (k % 1 + 1) % 1;
  const h = hue * 6, i = Math.floor(h), f = h - i;
  const q = Math.round((1 - f) * 255), t = Math.round(f * 255);
  let rc;
  switch (i % 6) {
    case 0: rc = (255 << 16) | (t << 8); break;
    case 1: rc = (q << 16) | (255 << 8); break;
    case 2: rc = (255 << 8) | t; break;
    case 3: rc = (q << 8) | 255; break;
    case 4: rc = (t << 16) | 255; break;
    default: rc = (255 << 16) | q;
  }
  const br = (base >> 16) & 0xFF, bg = (base >> 8) & 0xFF, bb = base & 0xFF;
  const rr = (rc >> 16) & 0xFF, rg = (rc >> 8) & 0xFF, rb = rc & 0xFF;
  const a = 0.6;
  return ((Math.round(br + (rr - br) * a) << 16) | (Math.round(bg + (rg - bg) * a) << 8) | Math.round(bb + (rb - bb) * a));
}
export function mergeCol(a, b, coef) {
  const oa = colObj(a), ob = colObj(b);
  return objCol({
    r: oa.r + (ob.r - oa.r) * coef,
    g: oa.g + (ob.g - oa.g) * coef,
    b: oa.b + (ob.b - oa.b) * coef,
  });
}
export function getRainbow(c) {
  c = ((c % 1) + 1) % 1;
  const h = c * 6;
  const i = Math.floor(h), f = h - i;
  const q = Math.round((1 - f) * 255), t = Math.round(f * 255);
  switch (i % 6) {
    case 0: return (255 << 16) | (t << 8);
    case 1: return (q << 16) | (255 << 8);
    case 2: return (255 << 8) | t;
    case 3: return (q << 8) | 255;
    case 4: return (t << 16) | 255;
    default: return (255 << 16) | q;
  }
}
export function shuffleCol(c, n) {
  const o = colObj(c);
  const d = () => (Math.random() * 2 - 1) * n;
  return objCol({ r: o.r + d(), g: o.g + d(), b: o.b + d() });
}
export function cssCol(c, a = 1) {
  const o = colObj(c);
  return `rgba(${o.r},${o.g},${o.b},${a})`;
}

// ===== Frame : portion d'une spritesheet =====
export class Frame {
  constructor(img, sx, sy, sw, sh, flipX = false) {
    this.img = img; this.sx = sx; this.sy = sy; this.sw = sw; this.sh = sh;
    this.flipX = flipX;
    this.height = sh; // modifiable (card_dark)
    this.width = sw;
  }
  clone() { const f = new Frame(this.img, this.sx, this.sy, this.sw, this.sh, this.flipX); return f; }
}

// ===== Store : découpe de spritesheet (pix.Store) =====
export class Store {
  constructor(img) {
    this.img = img;
    this.frames = [];      // liste globale
    this.indexes = {};     // nom -> premier id
    this.anims = {};       // nom -> {frames:[], times:[]}
    this._curIndex = null;
  }
  addIndex(name) {
    this.indexes[name] = this.frames.length;
    this._curIndex = name;
  }
  slice(x, y, w, h, nx = 1, ny = 1, flipX = false) {
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++)
        this.frames.push(new Frame(this.img, x + i * w, y + j * h, w, h, flipX));
  }
  get(n, index) {
    if (typeof n === 'string') { index = n; n = 0; }
    const base = index != null ? this.indexes[index] : 0;
    return this.frames[base + n];
  }
  addAnim(name, frames, times) {
    const base = this.indexes[this._curIndex] ?? 0;
    // les frames d'anim sont relatives au dernier index ajouté AVANT addAnim
    this.anims[name] = { base: this.indexes[name] ?? base, frames, times: times || [1] };
  }
  getAnim(name) {
    const a = this.anims[name];
    return { store: this, name, base: a.base, frames: a.frames, times: a.times };
  }
}

// ===== Anim state =====
export class Anim {
  constructor(def, loop = true) {
    this.def = def;
    this.loop = loop;
    this.cursor = 0;   // index dans def.frames
    this.tick = 0;
    this.playSpeed = 1;
    this.onFinish = null;
  }
  currentFrame() {
    const d = this.def;
    return d.store.frames[d.base + d.frames[Math.min(this.cursor, d.frames.length - 1)]];
  }
  timeFor(i) {
    const t = this.def.times;
    return t[Math.min(i, t.length - 1)];
  }
  update() {
    if (this.playSpeed === 0) return;
    this.tick++;
    if (this.tick >= this.timeFor(this.cursor)) {
      this.tick = 0;
      this.cursor++;
      if (this.cursor >= this.def.frames.length) {
        if (this.loop) this.cursor = 0;
        else {
          this.cursor = this.def.frames.length - 1;
          this.playSpeed = 0;
          if (this.onFinish) this.onFinish();
        }
      }
    }
  }
  play(at) { this.playSpeed = 1; if (at != null) { this.cursor = at; this.tick = 0; } }
  stop() { this.playSpeed = 0; }
  gotoRandom() { this.cursor = Math.floor(Math.random() * this.def.frames.length); }
}

// ===== Graphics (flash.display.Graphics) =====
export class Graphics {
  constructor() { this.cmds = []; }
  clear() { this.cmds.length = 0; }
  beginFill(color, alpha = 1) { this.cmds.push(['F', color, alpha]); }
  endFill() { this.cmds.push(['EF']); }
  lineStyle(th, color = 0, alpha = 1) { this.cmds.push(['L', th, color, alpha]); }
  moveTo(x, y) { this.cmds.push(['M', x, y]); }
  lineTo(x, y) { this.cmds.push(['T', x, y]); }
  drawRect(x, y, w, h) { this.cmds.push(['R', x, y, w, h]); }
  drawCircle(x, y, r) { this.cmds.push(['C', x, y, r]); }
  render(ctx) {
    let fill = null, line = null;
    let px = 0, py = 0;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const c of this.cmds) {
      switch (c[0]) {
        case 'F': fill = { color: c[1], alpha: c[2] }; break;
        case 'EF': fill = null; break;
        case 'L': line = c[1] > 0 || c[1] === 0 ? { th: Math.max(c[1], 0.5), color: c[2], alpha: c[3] } : null;
          if (c[1] == null || c[1] === undefined) line = null; break;
        case 'M': px = c[1]; py = c[2]; break;
        case 'T':
          if (line) {
            ctx.strokeStyle = cssCol(line.color, line.alpha);
            ctx.lineWidth = line.th;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(c[1], c[2]);
            ctx.stroke();
          }
          px = c[1]; py = c[2];
          break;
        case 'R':
          if (fill) { ctx.fillStyle = cssCol(fill.color, fill.alpha); ctx.fillRect(c[1], c[2], c[3], c[4]); }
          if (line) {
            ctx.strokeStyle = cssCol(line.color, line.alpha); ctx.lineWidth = line.th;
            ctx.strokeRect(c[1], c[2], c[3], c[4]);
          }
          break;
        case 'C':
          ctx.beginPath();
          ctx.arc(c[1], c[2], Math.max(c[3], 0), 0, 6.2832);
          if (fill) { ctx.fillStyle = cssCol(fill.color, fill.alpha); ctx.fill(); }
          if (line) { ctx.strokeStyle = cssCol(line.color, line.alpha); ctx.lineWidth = line.th; ctx.stroke(); }
          break;
      }
    }
  }
}

// ===== Filtres approximés =====
// {type:'glow', blur, strength, color} | {type:'shadow', dx, dy, color, alpha, blur}

// ===== DObj : objet d'affichage =====
let TINT_CANVAS = null;
export class DObj {
  constructor() {
    this.x = 0; this.y = 0;
    this.scaleX = 1; this.scaleY = 1;
    this.rotation = 0; // degrés (comme flash)
    this.alpha = 1;
    this.visible = true;
    this.children = [];
    this.parent = null;
    this.blendMode = null;   // 'add' → lighter
    this.filters = [];       // approximation
    this.tint = null;        // {color, coef} → setPercentColor
    this.colAdd = 0;         // setColor offset (éclaircit/assombrit)
    this.graphics = null;    // lazy
    this.name = '';
  }
  get gfx() { if (!this.graphics) this.graphics = new Graphics(); return this.graphics; }
  addChild(c) {
    if (c.parent) c.parent.removeChild(c);
    c.parent = this;
    this.children.push(c);
    return c;
  }
  removeChild(c) {
    const i = this.children.indexOf(c);
    if (i >= 0) this.children.splice(i, 1);
    c.parent = null;
  }
  remove() { if (this.parent) this.parent.removeChild(this); }
  render(ctx) {
    if (!this.visible || this.alpha <= 0) return;
    ctx.save();
    ctx.translate(this.x, this.y);
    if (this.rotation) ctx.rotate(this.rotation * Math.PI / 180);
    if (this.scaleX !== 1 || this.scaleY !== 1) ctx.scale(this.scaleX, this.scaleY);
    ctx.globalAlpha *= mm(0, this.alpha, 1);
    const prevOp = ctx.globalCompositeOperation;
    if (this.blendMode === 'add') ctx.globalCompositeOperation = 'lighter';
    // filtres approximés (glow → shadow)
    let shadowSet = false;
    for (const f of this.filters) {
      if (f.type === 'glow') {
        ctx.shadowColor = cssCol(f.color, Math.min(f.strength ?? 1, 1));
        ctx.shadowBlur = f.blur * 2;
        shadowSet = true;
      } else if (f.type === 'shadow') {
        ctx.shadowColor = cssCol(f.color, f.alpha ?? 1);
        ctx.shadowOffsetX = (f.dx ?? 2) * 2;
        ctx.shadowOffsetY = (f.dy ?? 2) * 2;
        ctx.shadowBlur = (f.blur ?? 0) * 2;
        shadowSet = true;
      }
    }
    this.draw(ctx);
    if (this.graphics) this.graphics.render(ctx);
    for (const c of this.children) c.render(ctx);
    if (shadowSet) { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0; }
    ctx.globalCompositeOperation = prevOp;
    ctx.restore();
  }
  draw(ctx) {} // surchargé
  // utilitaires "Col."
  setPercentColor(coef, color) {
    this.tint = coef > 0 ? { coef, color } : null;
  }
  setColor(base, add) { this.colAdd = add; }
}

// dessine une frame avec teinte éventuelle
export function drawFrame(ctx, frame, dx, dy, dw, dh, tint, colAdd) {
  if (!frame || !frame.img) return;
  dw = dw ?? frame.sw; dh = dh ?? (frame.height ?? frame.sh);
  const sh = Math.min(frame.height ?? frame.sh, frame.sh);
  if ((tint && tint.coef > 0) || colAdd) {
    if (!TINT_CANVAS) {
      TINT_CANVAS = document.createElement('canvas');
      TINT_CANVAS.width = 512; TINT_CANVAS.height = 512;
    }
    const tc = TINT_CANVAS.getContext('2d');
    tc.clearRect(0, 0, frame.sw + 2, sh + 2);
    tc.globalCompositeOperation = 'source-over';
    tc.drawImage(frame.img, frame.sx, frame.sy, frame.sw, sh, 0, 0, frame.sw, sh);
    if (tint && tint.coef > 0) {
      tc.globalCompositeOperation = 'source-atop';
      tc.fillStyle = cssCol(tint.color, mm(0, tint.coef, 1));
      tc.fillRect(0, 0, frame.sw, sh);
    }
    if (colAdd) {
      tc.globalCompositeOperation = colAdd > 0 ? 'lighter' : 'difference';
      const n = Math.abs(colAdd);
      tc.fillStyle = `rgba(${n},${n},${n},1)`;
      tc.globalCompositeOperation = 'source-atop';
      tc.fillStyle = colAdd > 0 ? `rgba(255,255,255,${mm(0, n / 255, 1)})` : `rgba(0,0,0,${mm(0, n / 255, 1)})`;
      tc.fillRect(0, 0, frame.sw, sh);
    }
    tc.globalCompositeOperation = 'source-over';
    if (frame.flipX) {
      ctx.save(); ctx.scale(-1, 1);
      ctx.drawImage(TINT_CANVAS, 0, 0, frame.sw, sh, -dx - dw, dy, dw, dh);
      ctx.restore();
    } else ctx.drawImage(TINT_CANVAS, 0, 0, frame.sw, sh, dx, dy, dw, dh);
  } else {
    if (frame.flipX) {
      ctx.save(); ctx.scale(-1, 1);
      ctx.drawImage(frame.img, frame.sx, frame.sy, frame.sw, sh, -dx - dw, dy, dw, dh);
      ctx.restore();
    } else ctx.drawImage(frame.img, frame.sx, frame.sy, frame.sw, sh, dx, dy, dw, dh);
  }
}

// ===== Element (pix.Element) : bitmap simple, ancré au centre par défaut =====
export class Element extends DObj {
  constructor() {
    super();
    this.frame = null;
    this.ax = 0.5; this.ay = 0.5; // alignement
    this.anim = null;
  }
  setAlign(ax, ay) { this.ax = ax; this.ay = ay; }
  drawFrame(frame, ax, ay) {
    this.frame = frame;
    if (ax != null) this.ax = ax;
    if (ay != null) this.ay = ay;
    this.anim = null;
  }
  setAnim(def, loop = true) {
    this.anim = new Anim(def, loop);
    this.frame = this.anim.currentFrame();
  }
  get width() { return this.frame ? this.frame.sw * Math.abs(this.scaleX) : 0; }
  get height() { return this.frame ? this.frame.sh * Math.abs(this.scaleY) : 0; }
  get currentFrame() { return this.anim ? this.anim.currentFrame() : this.frame; }
  pxx() { this.x = Math.round(this.x); this.y = Math.round(this.y); }
  draw(ctx) {
    const fr = this.currentFrame;
    if (!fr) return;
    const h = fr.height ?? fr.sh;
    drawFrame(ctx, fr, -fr.sw * this.ax, -h * this.ay, fr.sw, h, this.tint, this.colAdd);
  }
  kill() {
    Sprite.all = Sprite.all.filter(s => s !== this);
    this.remove();
  }
  clear() {
    this.frame = null; this.anim = null;
    this.children.length = 0;
    if (this.graphics) this.graphics.clear();
    this.tint = null; this.colAdd = 0;
    this.alpha = 1; this.scaleX = this.scaleY = 1; this.rotation = 0;
    this.visible = true; this.blendMode = null; this.filters = [];
  }
}

// ===== Sprite (pix.Sprite) : Element auto-animé, registre global =====
export class Sprite extends Element {
  constructor() {
    super();
    Sprite.all.push(this);
  }
  update() {
    if (this.anim) {
      this.anim.update();
      this.frame = this.anim.currentFrame();
    }
  }
}
Sprite.all = [];

// ===== Extendable (pix.Extendable) : barre 9-slice horizontale =====
export class Extendable extends DObj {
  constructor(frame, capW, h) {
    super();
    this.frame = frame;
    this.capW = capW;
    this.h = h;
    this.w = frame.sw;
  }
  setWidth(w) { this.w = Math.max(0, w); }
  get width() { return this.w; }
  draw(ctx) {
    const f = this.frame, cw = Math.min(this.capW, this.w / 2);
    if (this.w <= 0) return;
    const t = this.tint, ca = this.colAdd;
    // gauche
    drawFrame(ctx, new Frame(f.img, f.sx, f.sy, cw, f.sh), 0, 0, cw, f.sh, t, ca);
    // milieu étiré
    if (this.w > this.capW * 2) {
      drawFrame(ctx, new Frame(f.img, f.sx + this.capW, f.sy, f.sw - this.capW * 2, f.sh),
        cw, 0, this.w - cw * 2, f.sh, t, ca);
    }
    // droite
    drawFrame(ctx, new Frame(f.img, f.sx + f.sw - cw, f.sy, cw, f.sh), this.w - cw, 0, cw, f.sh, t, ca);
  }
}

// ===== Texte bitmap (pix.Font / pix.Text) =====
export class BitmapFont {
  // découpe : chiffres 0-9 (+ éventuel char spécial)
  constructor(img, cw, ch, x, y, n = 10, rows = 1) {
    this.img = img; this.cw = cw; this.ch = ch;
    this.frames = [];
    let k = 0;
    for (let r = 0; r < rows; r++)
      for (let i = 0; i < Math.ceil(n / rows); i++) {
        if (k >= n) break;
        this.frames.push(new Frame(img, x + i * cw, y + r * ch, cw, ch));
        k++;
      }
    this.special = {};
  }
  setSpecialChar(ch, id) { this.special[ch] = id; }
}
export class BitmapText extends DObj {
  constructor(font) {
    super();
    this.font = font;
    this.text = '';
    this.ec = 0; // espacement additionnel
    this.wave = null;
  }
  setText(t) { this.text = String(t); }
  // pix.Text.setWave(amp, phase, len, speed, decay) : les lettres ondulent
  // verticalement, décalées les unes des autres, l'amplitude s'amortissant.
  setWave(amp, phase = 0, len = 60, speed = 80, decay = 0.9) {
    this.wave = { amp, phase, len, speed, decay, t: 0 };
  }
  // pix.Text.squeeze(n) : le texte s'écrase jusqu'à disparaître (coef -> 0)
  squeeze(n) { this.squeezeInc = n; }
  get step() { return this.font.cw + this.ec; }
  get textWidth() { return Math.max(0, this.text.length * this.step - this.ec); }
  update() {
    if (this.wave) {
      this.wave.t++;
      this.wave.amp *= this.wave.decay;
      if (Math.abs(this.wave.amp) < 0.1) this.wave = null;
    }
    if (this.squeezeInc) {
      this.coef = Math.max(0, (this.coef == null ? 1 : this.coef) + this.squeezeInc);
      this.scaleY = this.coef;
      this.scaleX = 1 + (1 - this.coef) * 0.6;   // s'aplatit en s'élargissant
      this.alpha = this.coef;
    }
  }
  draw(ctx) {
    // à coef 0 l'échelle verticale est nulle : la matrice devient singulière et
    // bloque les tracés suivants sur certains rendus. On ne dessine simplement plus.
    if (this.coef === 0) return;
    let x = this.align === 0.5 ? -this.textWidth / 2 : 0;
    const f = this.font;
    for (let i = 0; i < this.text.length; i++) {
      const ch = this.text[i];
      const id = ch >= '0' && ch <= '9' ? ch.charCodeAt(0) - 48 : f.special[ch];
      if (id == null) { x += this.step; continue; }
      let dy = 0;
      if (this.wave) {
        const w = this.wave;
        dy = Math.sin(w.phase + i * (6.28 / (w.len / 10)) + w.t * (w.speed / 400)) * w.amp;
      }
      drawFrame(ctx, f.frames[id], x, dy - f.ch / 2, f.cw, f.ch, this.tint, this.colAdd);
      x += this.step;
    }
  }
}

// ===== Champ texte (approx TextField, police 04b03/nokia → pixel) =====
export class TextField extends DObj {
  constructor(color = 0xFFFFFF, size = 10, align = 0, font = '04b03') {
    super();
    this.color = color;
    this.size = size;
    this.align = align; // -1 gauche, 0 centre, 1 droite
    this.fontName = font;
    this.text = '';
    this.width = null;
    this.wordWrap = false;
    this.shadow = null; // {color, dy}
  }
  set htmlText(t) {
    // retire les <font color>...</font> mais garde les couleurs par segment
    this._segments = [];
    const re = /<font color=['"]?#?([0-9a-fA-F]{6})['"]?>(.*?)<\/font>/g;
    let last = 0, m;
    const raw = String(t).replace(/<br\s*\/?>/g, '\n');
    while ((m = re.exec(raw))) {
      if (m.index > last) this._segments.push({ text: raw.slice(last, m.index), color: this.color });
      this._segments.push({ text: m[2], color: parseInt(m[1], 16) });
      last = re.lastIndex;
    }
    if (last < raw.length) this._segments.push({ text: raw.slice(last), color: this.color });
    this.text = this._segments.map(s => s.text).join('');
  }
  get textWidth() {
    return measurePix(this.text.split('\n').reduce((a, b) => a.length > b.length ? a : b, ''), this.size);
  }
  get textHeight() { return this.text.split('\n').length * (this.size + 2); }
  draw(ctx) {
    ctx.font = `${this.size}px "snake-pix", monospace`;
    ctx.textBaseline = 'top';
    let lines;
    if (this.wordWrap && this.width) {
      lines = [];
      for (const para of this.text.split('\n')) {
        let cur = '';
        for (const w of para.split(' ')) {
          const test = cur ? cur + ' ' + w : w;
          if (ctx.measureText(test).width > this.width && cur) { lines.push(cur); cur = w; }
          else cur = test;
        }
        lines.push(cur);
      }
    } else lines = this.text.split('\n');
    let y = 0;
    for (const line of lines) {
      const w = ctx.measureText(line).width;
      let x = 0;
      if (this.align === -1) x = this.width != null ? (this.width - w) / 2 * 0 : 0;
      if (this.align === 0 && this.width != null) x = (this.width - w) / 2;
      if (this.align === 1 && this.width != null) x = this.width - w;
      if (this.shadow) {
        ctx.fillStyle = cssCol(this.shadow.color, 1);
        ctx.fillText(line, x, y + (this.shadow.dy ?? 1));
      }
      ctx.fillStyle = cssCol(this.tint && this.tint.coef >= 1 ? this.tint.color : this.color, 1);
      ctx.fillText(line, x, y);
      y += this.size + 2;
    }
  }
}
function measurePix(t, size) {
  // approximation avant chargement police : 0.6em par char
  const c = document.createElement('canvas').getContext('2d');
  c.font = `${size}px "snake-pix", monospace`;
  return c.measureText(t).width;
}

// ===== DepthManager =====
export class DepthManager {
  constructor(parent) {
    this.root = new DObj();
    parent.addChild(this.root);
    this.layers = [];
  }
  layer(d) {
    if (!this.layers[d]) {
      const l = new DObj();
      this.layers[d] = l;
      // insère dans l'ordre
      const kids = this.root.children;
      l.parent = this.root;
      let at = kids.length;
      for (let i = 0; i < kids.length; i++) {
        if (kids[i]._depth > d) { at = i; break; }
      }
      l._depth = d;
      kids.splice(at, 0, l);
    }
    return this.layers[d];
  }
  add(obj, d) { this.layer(d).addChild(obj); return obj; }
  over(obj) {
    // remet au dessus de son layer
    if (obj.parent) { const p = obj.parent; p.removeChild(obj); p.addChild(obj); }
  }
}

// ===== Screen : canvas final =====
export class Screen {
  constructor(canvas, root, scale = 2) {
    this.canvas = canvas;
    this.root = root;
    this.scale = scale;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.x = 0; this.y = 0;
  }
  update() {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(this.scale, 0, 0, this.scale, this.x * this.scale, this.y * this.scale);
    this.root.render(ctx);
  }
}

// ===== chargement d'images =====
export function loadImage(src) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = rej;
    im.src = src;
  });
}

// transforme le blanc pur en transparent (makeTransp) via canvas
export function makeTransp(img, alsoColor) {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, c.width, c.height);
  const px = d.data;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i] === 255 && px[i + 1] === 255 && px[i + 2] === 255) px[i + 3] = 0;
  }
  ctx.putImageData(d, 0, 0);
  return c;
}
