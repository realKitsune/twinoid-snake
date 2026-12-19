// Port de Bonus.hx : objets bonus qui apparaissent aléatoirement dans l'arène
import { Gfx } from './gfx.js';
import { Part } from './part.js';
import { Stage } from './stage.js';
import { R } from './ctx.js';
import { FX } from './fx.js';
import * as PFX from './passivefx.js';
import * as BFX from './bonusfx.js';
import { Fruit } from './fruit.js';

const BONUS_TIMER = 360;
const BONUS_LIST = [
  'BONUS_DYNAMITE', 'BONUS_SCISSOR', 'BONUS_CHEST', 'BONUS_FLUTE', 'BONUS_GUITAR', 'BONUS_TRUMPET',
  'BONUS_RING', 'BONUS_PILLULE', 'BONUS_MOLECULE', 'BONUS_BIG_MOLECULE', 'BONUS_ROD', 'BONUS_MATCHES',
  'BONUS_GRAIN', 'BONUS_BELL', 'BONUS_SHIELD', 'BONUS_VIET', 'BONUS_AMULET_RED', 'BONUS_AMULET_GREEN',
  'BONUS_AMULET_BLUE', 'BONUS_CARD', 'BONUS_SHIELD_BLUE',
];
const BONUS_WEIGHTS = {
  BONUS_DYNAMITE: 24, BONUS_SCISSOR: 24, BONUS_CHEST: 12, BONUS_FLUTE: 6, BONUS_GUITAR: 4, BONUS_TRUMPET: 2,
  BONUS_RING: 6, BONUS_PILLULE: 10, BONUS_MOLECULE: 8, BONUS_BIG_MOLECULE: 1, BONUS_ROD: 1, BONUS_MATCHES: 6,
  BONUS_GRAIN: 4, BONUS_BELL: 1, BONUS_SHIELD: 6, BONUS_VIET: 1, BONUS_AMULET_RED: 2, BONUS_AMULET_GREEN: 2,
  BONUS_AMULET_BLUE: 2, BONUS_CARD: 3, BONUS_SHIELD_BLUE: 0,
};

export class Bonus extends Part {
  static POOL2 = [];
  static data = null;

  constructor(t) {
    super();
    this.backPool = Bonus.POOL2;
    this.initBonus(t);
  }
  initBonus(t) {
    this.type = t;
    this.timer = BONUS_TIMER;
    R.game.bonus.push(this);
    this.weight = 0.6;
    this.frictBounceZ = 0.5;
    const gid = BONUS_LIST.indexOf(t);
    this.sprite.drawFrame(Gfx.bonus.get(gid));
    R.stage.dm.add(this.sprite, Stage.DP_FRUITS);
    this.dropShade(true);
    this.setBox();
  }
  static get(t) {
    if (Bonus.POOL2.length === 0) return new Bonus(t);
    const p = Bonus.POOL2.pop();
    p.init();
    p.initBonus(t);
    return p;
  }
  update() {
    if (this.timer < 80) this.blink(2);
    super.update();
  }
  updatePos() { super.updatePos(); this.sprite.pxx(); }
  vanish() { this.kill(); }
  timeUp() {
    // Kleenex : un bonus qui expire (non ramassé) rapporte 3500 points (Bonus.timeUp)
    if (R.game.have('KLEENEX', true)) R.game.incScore(3500, this.x, this.y);
    // this.kill() et pas super.kill() : il faut AUSSI retirer le bonus de g.bonus,
    // sinon il reste invisible mais toujours activable au passage du serpent (et la
    // pièce retournée au pool pouvait être suivie deux fois)
    this.kill();
  }
  kill() {
    super.kill();
    const a = R.game.bonus;
    const i = a.indexOf(this);
    if (i >= 0) a.splice(i, 1);
  }

  trig() {
    const g = R.game, sn = g.snake, seed = g.seed;
    g.gameLog.bonus.push(this.type);
    switch (this.type) {
      case 'BONUS_DYNAMITE': {
        g.dynamiteCount++;
        let n = 6 * g.dynamiteCount;
        if (g.have('ZIPPO', true)) n *= 2;
        sn.explode(n);
        break;
      }
      case 'BONUS_SCISSOR':
        sn.cut(Math.floor(sn.length * 0.1), true, true);
        break;
      case 'BONUS_CHEST': {
        const max = 8;
        const speed = g.have('LASSO', true) ? 1 : 5;   // Lasso : les fruits du coffre sortent doucement
        for (let i = 0; i < max; i++) {
          const a = (i / max) * 6.28;
          const fr = Fruit.get(g.getRandomFruitRank());
          fr.x = this.x; fr.y = this.y;
          fr.z = -(fr.box.h * 0.5 + 1);
          fr.timer *= 2;
          fr.launch(a, seed.rand() * speed, -(0.5 + seed.rand() * 3));
        }
        break;
      }
      case 'BONUS_RING': {
        const max = 8, ray = 30;
        let rank = 0;
        const fr0 = sn.getNearestFruit();
        if (fr0) rank = fr0.data.rank;
        for (let i = 0; i < max; i++) {
          const a = (i / max) * 6.28;
          const nx = this.x + Math.cos(a) * ray, ny = this.y + Math.sin(a) * ray;
          if (!R.stage.isIn(nx, ny, 10)) continue;
          const fr = Fruit.get(rank);
          fr.x = nx; fr.y = ny;
          fr.specialSpawn();
          fr.updatePos();
        }
        break;
      }
      case 'BONUS_PILLULE':
        g.incScore(3000, this.x, this.y - 14);
        if (g.have('ECSTASY', true)) g.incFrutipower(8);
        new BFX.Pillule();                       // boost modéré (=3) 70 frames, pas +40
        break;
      case 'BONUS_MOLECULE': g.incFrutipower(6); break;
      case 'BONUS_BIG_MOLECULE': g.incFrutipower(18); break;
      case 'BONUS_ROD': {
        const fr = Fruit.get();
        const p = R.stage.getRandomPos(30, 60);
        fr.setScale(3);
        fr.x = p.x; fr.y = p.y;
        fr.z = -70;
        fr.scoreCoef *= 10;
        fr.calCoef *= 10;
        break;
      }
      case 'BONUS_CARD':
        if (g.cards.length > 0) g.cards[seed.random(g.cards.length)].flip();
        break;
      case 'BONUS_SHIELD_BLUE':
        g.incScore(g.shield * 4000, this.x, this.y);
        break;
      case 'BONUS_SHIELD':
        g.incShield(1);
        break;
      case 'BONUS_AMULET_RED': explodeFruits(this.x, this.y, 'Red', 10); break;
      case 'BONUS_AMULET_GREEN': explodeFruits(this.x, this.y, 'Green', 10); break;
      case 'BONUS_AMULET_BLUE': explodeFruits(this.x, this.y, 'Blue', 10); break;
      // traînées de fruits : flûte (1), guitare (cercle de 4), trompette (éventail de 4)
      case 'BONUS_FLUTE':
        new BFX.FruitPath(this.x, this.y, sn.angle, g.getRandomFruitRank());
        break;
      case 'BONUS_GUITAR': {
        const rank = g.getRandomFruitRank();
        for (let i = 0; i < 4; i++) new BFX.FruitPath(this.x, this.y, (i / 4) * 6.28 + 0.77, rank);
        break;
      }
      case 'BONUS_TRUMPET': {
        const rank = g.getRandomFruitRank();
        for (let i = 0; i < 4; i++) new BFX.FruitPath(this.x, this.y, (i / 3) * 1.57 + sn.angle - 0.77, rank);
        break;
      }
      case 'BONUS_MATCHES': new BFX.Matches(); break;
      case 'BONUS_GRAIN': new BFX.Grain(this.x, this.y); break;
      case 'BONUS_BELL': new BFX.Bell(); break;
      case 'BONUS_VIET': new BFX.DrainFrutipower(2); break;
      case 'BONUS_GETA': break;
      default: break;
    }
    // « ON BONUS TRIG » (à chaque bonus ramassé, source Bonus.trig)
    if (g.have('BRAKE', true)) new FX.Brake();
    if (g.have('MAGIC_POWDER') && g.have('DETONATOR')) new PFX.MagicPowder(6);
    this.kill();
  }

  hitTest2(rect) {
    const bx = this.box.x + this.x, by = this.box.y + this.y;
    return bx < rect.x + rect.w && bx + this.box.w > rect.x &&
           by < rect.y + rect.h && by + this.box.h > rect.y;
  }
  setBox() {
    // boîte de collision approximative (32x32 centrée)
    this.box = { x: -12, y: -12, w: 24, h: 24 };
  }
  checkBorderBounce() {
    const st = R.stage, ray = 12;
    if (this.x < ray || this.x > st.width - ray) {
      this.vx *= -this.frictBounceZ;
      this.x = Math.max(ray, Math.min(this.x, st.width - ray));
    }
    if (this.y < ray || this.y > st.height - ray) {
      this.vy *= -this.frictBounceZ;
      this.y = Math.max(ray, Math.min(this.y, st.height - ray));
    }
  }

  static cloneData() {
    Bonus.data = BONUS_LIST.map(id => ({ id, weight: BONUS_WEIGHTS[id] }));
  }
  static trySpawn() {
    const g = R.game;
    const n = 10;
    if (g.gtimer % n > 0 || g.have('TRAINING')) return;
    let nothing = 10000; // Cs.FREQ_BONUS
    if (g.have('WINDMILL_SMALL')) nothing *= 0.9;
    if (g.have('WINDMILL_BIG')) nothing *= 0.6;
    Bonus.spawnRandom(Math.floor(nothing));
  }
  static spawnRandom(nothing = 0) {
    if (!Bonus.data) Bonus.cloneData();
    let sum = nothing;
    for (const o of Bonus.data) sum += o.weight;
    const rnd = R.game.seed.random(sum);
    let acc = 0;
    for (const o of Bonus.data) {
      acc += o.weight;
      if (acc > rnd) { Bonus.spawn(o.id); break; }
    }
  }
  static spawn(t) {
    if ((t === 'BONUS_SCISSOR' || t === 'BONUS_FLUTE' || t === 'BONUS_GUITAR' || t === 'BONUS_TRUMPET') && R.game.have('BAT', true)) return null;
    const b = new Bonus(t);
    const p = R.stage.getRandomPos(20, 40);
    b.x = p.x; b.y = p.y;
    return b;
  }
  static incWeight(type, inc) {
    if (!Bonus.data) Bonus.cloneData();
    const o = Bonus.data.find(o => o.id === type);
    if (o) o.weight += inc;
  }
}

function explodeFruits(x, y, tag, n) {
  const g = R.game;
  for (let i = 0; i < n; i++) {
    const rank = Fruit.getNearest(g.getRandomFruitRank(), tag);
    const fr = Fruit.get(rank);
    fr.x = x; fr.y = y;
    fr.launch((i / n) * 6.28, 1 + g.seed.rand() * 3, -(1 + g.seed.rand() * 2));
    fr.updatePos();
  }
}
