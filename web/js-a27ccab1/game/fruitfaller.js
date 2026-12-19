// Port de FruitFaller.hx : des fruits tombent et se gravent dans un calque dès
// qu'ils touchent le sol ou un fruit déjà posé, formant un tas au fil du temps.
// Trois calques sont superposés avec des teintes différentes pour donner de la
// profondeur (cf. Game.debriefing).
import { Gfx } from './gfx.js';
import { FRUITS } from '../data.js';

const FRUIT_MAX = FRUITS.length;

export class FruitFaller {
  constructor(w, h, tintCoef, tintColor, menu = null) {
    this.ww = w;
    this.hh = h;
    this.menu = menu;
    this.stop = -10;
    this.fruits = [];

    // calque où les fruits s'accumulent
    this.board = document.createElement('canvas');
    this.board.width = w;
    this.board.height = h;
    this.bctx = this.board.getContext('2d');
    this.bctx.imageSmoothingEnabled = false;

    // calque de travail pour empiler sous les fruits déjà posés
    this.tmp = document.createElement('canvas');
    this.tmp.width = w;
    this.tmp.height = h;
    this.tctx = this.tmp.getContext('2d');
    this.tctx.imageSmoothingEnabled = false;

    this.tintCoef = tintCoef;
    this.tintColor = tintColor;
    this._sprites = new Map();
  }

  // sprite de fruit pré-teinté (la teinte du calque est constante)
  sprite(gid) {
    if (this._sprites.has(gid)) return this._sprites.get(gid);
    const fr = Gfx.fruits.get(gid, 'main');
    const c = document.createElement('canvas');
    c.width = fr.sw;
    c.height = fr.sh;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(fr.img, fr.sx, fr.sy, fr.sw, fr.sh, 0, 0, fr.sw, fr.sh);
    if (this.tintCoef > 0) {
      ctx.globalCompositeOperation = 'source-atop';
      ctx.globalAlpha = this.tintCoef;
      ctx.fillStyle = `#${(this.tintColor >>> 0).toString(16).padStart(6, '0')}`;
      ctx.fillRect(0, 0, c.width, c.height);
    }
    this._sprites.set(gid, c);
    return c;
  }

  spawn() {
    const gid = this.menu
      ? this.menu[Math.floor(Math.random() * this.menu.length)]
      : Math.floor(Math.random() * FRUIT_MAX);
    this.fruits.push({
      gid, x: Math.floor(Math.random() * this.ww), y: -16,
      speed: 0.5 + Math.random(), life: 0,
    });
  }

  // un pixel déjà gravé à cet endroit ? (équivalent de FruitFaller.hit)
  hit(x, y) {
    const px = Math.floor(x), py = Math.floor(y);
    if (px < 0 || py < 0 || px >= this.ww || py >= this.hh) return false;
    return this.bctx.getImageData(px, py, 1, 1).data[3] > 0;
  }

  update(tick) {
    if (this.stop > 40) return;
    if (tick % 6 === 0) this.spawn();
    this.stop += 2;

    for (const fr of this.fruits.slice()) {
      fr.y += fr.speed;
      fr.life++;
      if (fr.life > 5) this.stop--;
      if (fr.y > this.hh || this.hit(fr.x, fr.y)) {
        // le fruit se grave SOUS ceux déjà posés (le calque est redessiné par-dessus)
        const sp = this.sprite(fr.gid);
        this.tctx.clearRect(0, 0, this.ww, this.hh);
        this.tctx.drawImage(this.board, 0, 0);
        this.bctx.drawImage(sp, Math.round(fr.x - sp.width / 2), Math.round(fr.y - sp.height / 2));
        this.bctx.drawImage(this.tmp, 0, 0);
        this.fruits.splice(this.fruits.indexOf(fr), 1);
      }
    }
    if (this.stop < 0) this.stop = 0;
  }

  render(ctx) {
    ctx.drawImage(this.board, 0, 0);
    for (const fr of this.fruits) {
      const sp = this.sprite(fr.gid);
      ctx.drawImage(sp, Math.round(fr.x - sp.width / 2), Math.round(fr.y - sp.height / 2));
    }
  }
}
