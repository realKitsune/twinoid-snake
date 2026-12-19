// Port de Fruit.hx
import { FRUITS } from '../data.js';
import { mm } from './engine.js';
import { Gfx } from './gfx.js';
import { Part } from './part.js';
import { Stage } from './stage.js';
import { R } from './ctx.js';
import { FX } from './fx.js';

const FRUIT_TIMER = 360;
const TIME_BLINK = 80;

export class Fruit extends Part {
  static POOL2 = [];
  static boxes = [];
  static tagStats = null;
  static negatives = null;

  constructor(rank) {
    super();
    this.backPool = Fruit.POOL2;
    this.initFruit(rank);
  }
  initFruit(rank) {
    const g = R.game;
    this.edible = true;
    this.light = false;
    this.death = false;
    this.rotten = false;
    this.etheral = false;
    this.dummy = false;
    this.star = false;
    if (rank == null) rank = g.getRandomFruitRank();
    this.data = Fruit.getData(rank);
    this.gid = Fruit.getId(rank);
    this.baseScore = Fruit.getAverageScore(rank);
    g.fruits.push(this);

    this.rx = 14; this.ry = 14;
    this.x = 0; this.y = 0; this.z = 0;
    this.scale = 1;
    this.ray = 0;
    this.weight = 0.2;
    this.frictBounceZ = 0.75;
    this.frict = 0.95;
    this.scoreCoef = 1;
    this.calCoef = 1;
    this.vitCoef = 1;
    this.active = true;
    this.weightSleep = true;

    // durée de vie
    let t = FRUIT_TIMER * this.data.sta * 0.075;
    if ((this.data.score < 0 || g.have('OGM')) && !this.has('Shit') && g.have('DESHERBANT', true)) t *= 0.4;
    if (g.have('HOURGLASS')) t *= 2;
    if (this.has('Shit') && g.have('KLEENEX')) t *= 0.6;
    if (this.has('Shit') && g.have('BROOM')) t *= 0.6;
    this.timer = Math.floor(t);

    if (this.data.score < 0) g.have('IDOL', true);

    // gfx
    const fr = Gfx.fruits.get(this.gid, 'main');
    this.sprite.drawFrame(fr);
    R.stage.dm.add(this.sprite, Stage.DP_FRUITS);
    this.dropShade(true);
    this.setBox();

    const plunger = g.numCard('PLUNGER');
    if (plunger > 0) new FX.DragFruit(this, plunger);
  }
  static get(rank) {
    if (Fruit.POOL2.length === 0) return new Fruit(rank);
    const p = Fruit.POOL2.pop();
    p.init();
    p.initFruit(rank);
    return p;
  }
  update() {
    if (this.timer < TIME_BLINK) this.blink(2);
    super.update();
  }
  updatePos() {
    super.updatePos();
    this.sprite.pxx();
  }
  timeUp() {
    const g = R.game;
    // serre
    if (g.have('GREEN_HOUSE')) {
      let next = null;
      if (this.has('Green')) next = 'Red';
      if (this.has('Red') && g.have('OGM')) next = 'Blue';
      if (next != null) {
        const fr = Fruit.get(Fruit.getNearest(this.data.rank, next));
        fr.x = this.x; fr.y = this.y;
        fr.launch(0, 0, -2);
        fr.updatePos();
        this.kill();
        return;
      }
    }
    let penalty = true;
    if (this.has('Shit')) penalty = false;
    if (this.has('Leaf') && g.have('ZIPPO', true)) {
      penalty = false;
      this.fxBurn();
    } else if (g.have('MUSHROOM', true)) {
      const score = -this.getScore();
      g.incScore(score);
      new FX.Score(this.x, this.y, score);
    }
    if (FX.Virus.me) FX.Virus.me.onFruitVanish(this);
    if ((this.data.score < 0 || g.have('OGM')) && g.have('DESHERBANT')) penalty = false;
    FX.Wotp.GRAVEYARD.push(this.data.rank);
    if (penalty) {
      if (g.protect()) this.fxProtect();
      else {
        g.incFrutipower(-6);
        this.fxCrane();
      }
    }
    this.kill();
  }
  checkBorderBounce() {
    const st = R.stage;
    if (this.x < this.rx || this.x > st.width - this.rx) {
      this.vx *= -this.frictBounceZ;
      this.x = mm(this.rx, this.x, st.width - this.rx);
    }
    if (this.y < this.ry || this.y > st.height - this.ry) {
      this.vy *= -this.frictBounceZ;
      this.y = mm(this.ry, this.y, st.height - this.ry);
    }
  }

  getScore() {
    const g = R.game;
    let sc = this.baseScore * this.data.score * 0.1;
    const h = (id, show, ready) => g.have(id, show, ready);
    // swap
    const lim = 50 + (h('WINDMILL_SMALL') ? 100 : 0) + (h('WINDMILL_BIG') ? 300 : 0);
    if (sc < lim && h('KETCHUP', true)) sc = lim;
    // add
    sc += 100 * g.numCard('SALT');
    sc += 200 * g.numCard('PEPPER');
    sc += 200 * g.numCard('MUSTARD') * g.shield;
    sc += FX.MagicPowder.MAX;
    // multiply
    sc *= this.scoreCoef;
    if (g.snake.rainbow) sc *= 2;
    if (h('OGM')) sc *= 2;
    if (h('BULL', false)) sc *= 2;
    if (this.has('Nut') && h('SQUIRREL', true)) sc *= 10;
    if (this.has('Sugar') && h('CANDY', true)) sc *= 1.5;
    if (this.has('Flower') && h('HONEYPOT', true)) sc *= 5;
    if (this.has('Leaf') && h('VINE_LEAF', true)) sc *= 0.5;
    if (this.timer < TIME_BLINK && h('CANDLE', true)) sc *= (2 * g.numCard('CANDLE'));
    if (this.data.rank < 50 && h('LADLE', true)) sc *= (2 * g.numCard('LADLE'));
    if (this.has('Red') && h('POTION_RED', true)) sc *= (2 * g.numCard('POTION_RED'));
    if (g.getTime() < 90000 && h('LOUD_SPEAKER', true)) sc *= (2 * g.numCard('LOUD_SPEAKER'));
    if (FX.Soap.ACTIVE && h('SOAP', true)) sc *= 2;
    // specific
    if (this.has('Red') && sc > 0 && h('BULL', true)) sc *= -1;
    return Math.floor(sc);
  }
  getCal() {
    if (this.light) return 0;
    const g = R.game;
    let cal = this.data.cal * this.calCoef;
    if (this.has('Leaf') && g.have('VINE_LEAF')) cal *= 0;
    if (this.data.rank < 50 + g.numCard('BAT') * 50 && g.have('SERINGUE', true)) cal *= 0;
    if (g.seed.random(3) === 0 && g.have('WORM', true)) cal *= 0;
    if (this.has('Blue') && g.have('DOLPHIN', true)) cal *= 0;
    if (this.data.score < 0 && g.have('HAY_STACK', true)) cal *= 0;
    if (g.have('OGM') && g.have('HAMBURGER', true)) cal *= 2;
    return cal;
  }
  getVit() {
    if (this.rotten) return 0;
    const g = R.game;
    let vit = this.data.vit * 0.1 * this.vitCoef;
    vit *= 0.4;
    if (g.have('STEROID')) vit *= 2;
    if (g.have('OGM')) vit *= 0.5;
    if (g.have('HAY_STACK') && this.data.score < 0) vit += 2;
    return vit;
  }

  unregister() {
    this.active = false;
    const a = R.game.fruits;
    const i = a.indexOf(this);
    if (i >= 0) a.splice(i, 1);
  }
  vanish() { this.kill(); }
  kill() {
    this.death = true;
    this.unregister();
    super.kill();
  }

  specialSpawn() {
    this.timer *= 2;
    this.launch(0, 0, -1.5);
    new FX.Flash(this.sprite);
    new FX.Sparkling(this.sprite, 15);
  }
  setScale(sc) {
    this.scale = sc;
    this.sprite.scaleX = sc;
    this.sprite.scaleY = sc;
    if (this.shade) { this.shade.scaleX = sc; this.shade.scaleY = sc; }
    this.setBox();
  }
  evolve(inc = 3) {
    let newRank = this.data.rank + inc;
    const fruitMax = 280;
    while (newRank < fruitMax && Fruit.getData(newRank) && Fruit.getData(newRank).freq > 1) newRank++;
    if (newRank > fruitMax) newRank = fruitMax;
    const fr = Fruit.get(newRank);
    fr.x = this.x; fr.y = this.y;
    fr.updatePos();
    fr.timer = this.timer + 50;
    this.kill();
    const e = new FX.Sparkling(fr.sprite, 20, 3);
    e.anim = 'line_fade';
    new FX.Flash(fr.sprite, 0.05);
    const onde = R.stage.getPart('onde', Stage.DP_UNDER_FX);
    onde.setPos(fr.x, fr.y);
  }

  has(tag) { return this.data.tags.includes(tag); }
  hitTest(tx, ty, ray) {
    const dx = tx - this.x, dy = ty - this.y;
    return Math.sqrt(dx * dx + dy * dy) < ray + 12;
  }
  hitTest2(rect, rz = 0) {
    // rect = {x,y,w,h}
    if (Math.abs(rz - this.z) > this.box.h * 0.5) return false;
    const bx = this.box.x + this.x, by = this.box.y + this.y;
    return bx < rect.x + rect.w && bx + this.box.w > rect.x &&
           by < rect.y + rect.h && by + this.box.h > rect.y;
  }

  // FX
  fxBurn() {
    const p = R.stage.getPart('burn');
    p.setPos(this.x, this.y);
  }
  fxProtect() {
    const p = Part.get();
    p.sprite.drawFrame(Gfx.fx.get('big_shield'));
    p.x = this.x; p.y = this.y;
    p.fadeType = 1;
    p.timer = 15;
    p.fadeLimit = p.timer;
    p.updatePos();
    R.stage.dm.add(p.sprite, Stage.DP_FX);
    p.sprite.blendMode = 'add';
    p.sprite.filters = [{ type: 'glow', blur: 8, strength: 0.5, color: 0xFFFFFF }];
  }
  fxCrane() {
    const p = R.stage.getPart('crane');
    p.x = this.x; p.y = this.y;
    p.fadeType = 1;
    p.timer = 16;
    p.vy = -0.5;
    p.updatePos();
    p.sprite.blendMode = 'add';
    p.sprite.filters = [{ type: 'glow', blur: 8, strength: 0.4, color: 0xFFFFFF }];
  }
  fxShade(color, blendMode) {
    const shade = Part.get();
    shade.sprite.drawFrame(Gfx.fruits.get(this.gid));
    R.stage.dm.add(shade.sprite, Stage.DP_SHADE);
    shade.x = this.sprite.x;
    shade.y = this.sprite.y;
    shade.timer = 10;
    shade.fadeType = 1;
    shade.sprite.setPercentColor(1, color);
    shade.sprite.blendMode = blendMode || null;
    shade.updatePos();
    return shade;
  }

  setBox() {
    if (!Fruit.boxes[this.gid]) {
      // bornes du sprite via canvas
      const fr = Gfx.fruits.get(this.gid);
      const c = document.createElement('canvas');
      c.width = 32; c.height = 32;
      const ctx = c.getContext('2d');
      ctx.drawImage(fr.img, fr.sx, fr.sy, 32, 32, 0, 0, 32, 32);
      const d = ctx.getImageData(0, 0, 32, 32).data;
      let minX = 32, minY = 32, maxX = 0, maxY = 0;
      for (let y = 0; y < 32; y++)
        for (let x = 0; x < 32; x++)
          if (d[(y * 32 + x) * 4 + 3] > 0) {
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
          }
      if (minX > maxX) { minX = minY = 12; maxX = maxY = 20; }
      Fruit.boxes[this.gid] = { x: minX - 16, y: minY - 16, w: maxX - minX + 1, h: maxY - minY + 1 };
    }
    const b = Fruit.boxes[this.gid];
    this.box = { x: b.x * this.scale, y: b.y * this.scale, w: b.w * this.scale, h: b.h * this.scale };
  }
  getRay() {
    let n = Math.max(-this.box.x, -this.box.y);
    n = Math.max(n, this.box.w - this.box.x);
    n = Math.max(n, this.box.h - this.box.y);
    return n;
  }

  // ===== statiques (données) =====
  static initStats() {
    if (Fruit.tagStats) return;
    const TAGS = ['Sugar', 'Red', 'Leaf', 'Small', 'Nut', 'Flower', 'Agrume', 'Green', 'Liane', 'Alien',
      'Berries', 'Long', 'Courge', 'Poire', 'Blue', 'Apple', 'Shit', 'Orange', 'Yellow', 'Pink'];
    Fruit.TAGS = TAGS;
    Fruit.tagStats = {};
    Fruit.negatives = [];
    for (const t of TAGS) Fruit.tagStats[t] = [];
    for (const data of FRUITS) {
      if (data.score < 0) Fruit.negatives.push(data.rank);
      for (const t of data.tags) Fruit.tagStats[t].push(data.rank);
    }
  }
  static getNearest(rank, tag) {
    Fruit.initStats();
    const list = tag == null ? Fruit.negatives : Fruit.tagStats[tag];
    return Fruit.getNearInList(rank, list);
  }
  static getNearInList(rank, list) {
    const a = list.slice();
    a.sort((x, y) => Math.abs(rank - x) - Math.abs(rank - y));
    while (a.length > 1 && R.game.seed.random(Fruit.getData(a[0]).freq) > 0) a.shift();
    return a[0];
  }
  static getClassic(rank) {
    while (rank < FRUITS.length && R.game.seed.random(Fruit.getData(rank).freq) > 0) rank++;
    return rank;
  }
  static getAverageScore(rank) {
    const n = Math.pow(rank + 4, 1.5);
    return Math.round(n / 10) * 10;
  }
  static getData(rank) {
    if (!Fruit._byRank) {
      Fruit._byRank = [];
      FRUITS.forEach(f => Fruit._byRank[f.rank] = f);
    }
    return Fruit._byRank[rank] || null;
  }
  static getId(rank) {
    const d = Fruit.getData(rank);
    return d ? d.gid : -1;
  }
}
