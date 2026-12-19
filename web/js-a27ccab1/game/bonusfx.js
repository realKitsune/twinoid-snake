// Port des fx/*.hx déclenchés par les BONUS (Bonus.trig) qui manquaient au portage :
// traînées de fruits (flûte/guitare/trompette), allumettes, sac de graines, cloche,
// sangsue (Viet) et pilule de vitesse. Noms/constantes repris du source.
import { scos, ssin } from './engine.js';
import { Gfx } from './gfx.js';
import { Part, LinePart } from './part.js';
import { Stage } from './stage.js';
import { Fruit } from './fruit.js';
import { R } from './ctx.js';
import * as PFX from './passivefx.js';
import { FRUITS } from '../data.js';

class Fx {
  constructor() { R.game.effects.push(this); }
  update() {}
  kill() { const a = R.game.effects, i = a.indexOf(this); if (i >= 0) a.splice(i, 1); }
  get sn() { return R.game.snake; }
}

// fx/FruitPath.hx : une traînée de fruits avance depuis (x,y) dans la direction `an`,
// pose un fruit tous les `freq` frames en montant en rang, jusqu'à sortir de l'arène.
export class FruitPath extends Fx {
  constructor(nx, ny, a, first, freq = 4) {
    super();
    this.x = nx; this.y = ny; this.an = a; this.rank = first;
    this.speed = 5; this.timer = 0; this.freq = freq;
  }
  update() {
    this.x += scos(this.an) * this.speed;
    this.y += ssin(this.an) * this.speed;
    this.timer++;
    if (this.timer % this.freq === 0) {
      const fr = Fruit.get(this.rank);
      fr.x = this.x; fr.y = this.y;
      fr.specialSpawn();
      this.rank = Fruit.getClassic(this.rank + 1);
    }
    if (!R.stage.isIn(this.x, this.y, 10) || this.rank >= FRUITS.length) this.kill();
  }
}

// fx/Matches.hx : brûle la queue par tronçons de 8px toutes les 10 images, 90 frames
// (x2 avec ZIPPO), en crachant des mini-flammes à la pointe de la queue.
export class Matches extends Fx {
  constructor() {
    super();
    this.timer = 90;
    if (R.game.have('ZIPPO')) this.timer *= 2;
  }
  update() {
    const sn = this.sn, g = R.game;
    if (!sn || sn.dead) { this.kill(); return; }
    if (g.gtimer % 10 === 0) {
      const q = sn.cut(8);
      if (q && q.setBurn) q.setBurn();
    }
    const o = sn.getRingData(sn.length);
    if (o && o.ring) {
      const p = R.stage.getPart('miniflame');
      const ec = 8;
      p.x = o.ring.x + (Math.random() - 0.5) * ec;
      p.y = o.ring.y + (Math.random() - 0.5) * ec;
      p.weight = -0.1;
    }
    if (this.timer-- === 0) this.kill();
  }
}

// fx/Grain.hx : le sac projette 16 graines qui poussent (5 images) puis donnent
// chacune un fruit ; FERTILIZER accélère la pousse, BUCKET la raccourcit.
export class Grain extends Fx {
  constructor(sx, sy, max = 16) {
    super();
    this.list = [];
    const g = R.game, seed = g.seed;
    for (let i = 0; i < max; i++) {
      const p = Part.get();
      p.sprite.drawFrame(Gfx.fx.get(0, 'grain'));
      R.stage.dm.add(p.sprite, Stage.DP_FRUITS);
      p.x = sx; p.y = sy;
      p.launch(i / max * 6.28, seed.rand() * 5, -(2 + seed.rand() * 3));
      p.weight = 0.2;
      p.dropShade();
      p.frict = 0.96;
      const o = { part: p, timer: 0, max: 40 + seed.random(600) };
      if (g.have('BUCKET')) o.max = 20 + seed.random(40);
      this.list.push(o);
    }
  }
  update() {
    const g = R.game;
    const inc = 1 + g.numCard('FERTILIZER') * 3;
    for (const o of this.list.slice()) {
      if (o.part.z < -1) continue;               // attend que la graine ait touché le sol
      o.timer += inc;
      const c = Math.min(o.timer / o.max, 1);
      if (c === 1) { this.spawnFruit(o); continue; }
      o.part.sprite.drawFrame(Gfx.fx.get(Math.floor(c * 5), 'grain'));
    }
    if (this.list.length === 0) this.kill();
  }
  spawnFruit(o) {
    const i = this.list.indexOf(o); if (i >= 0) this.list.splice(i, 1);
    o.part.kill();
    const fr = Fruit.get(R.game.getRandomFruitRank());
    fr.x = o.part.x; fr.y = o.part.y;
    fr.updatePos(); fr.specialSpawn();
  }
}

// fx/Bell.hx : convertit la longueur du serpent en fruits verts posés le long de la queue.
export class Bell extends Fx {
  constructor() {
    super();
    const sn = this.sn, g = R.game;
    this.EC = 14;
    this.timer = Math.floor(sn.length / (3 * this.EC));
    this.green = [];
    for (let rank = 0; rank < 160; rank++) {
      const data = Fruit.getData(rank);
      if (data && data.tags.includes('Green') && g.seed.random(data.freq) === 0) this.green.push(rank);
    }
    for (let i = this.green.length - 1; i > 0; i--) {   // mélange seedé
      const j = g.seed.random(i + 1);
      const t = this.green[i]; this.green[i] = this.green[j]; this.green[j] = t;
    }
  }
  update() {
    const sn = this.sn, g = R.game;
    if (g.gtimer % 3 !== 0) return;
    if (sn.length > 20 && this.green.length) {
      const rank = this.green.pop();
      this.green.unshift(rank);
      const o = sn.getRingData(sn.length);
      if (o && o.ring) {
        const fruit = Fruit.get(rank);
        fruit.x = o.ring.x; fruit.y = o.ring.y;
        fruit.specialSpawn();
        sn.length -= this.EC;
      }
    }
    if (this.timer-- === 0) this.kill();
  }
}

// fx/DrainFrutipower.hx : vide la frutibarre (BONUS_VIET = type 2 : réduit aussi le serpent).
export class DrainFrutipower extends Fx {
  constructor(t = 0) { super(); this.type = t; }
  update() {
    const g = R.game, sn = this.sn;
    g.incFrutipower(-1);
    if (this.type === 1) { if (g.gtimer % 2 === 0) g.incScore(750); }
    else if (this.type === 2) new PFX.Reduce(10, 1);
    if (g.frutipower === g.getFrutipowerMinimum() || (sn && sn.dead)) this.kill();
  }
}

// fx/Pillule.hx : boost de vitesse MODÉRÉ (boost = 3) pendant 70 images + traînée cyan.
export class Pillule extends Fx {
  constructor() { super(); this.timer = 70; }
  update() {
    const sn = this.sn;
    if (!sn) { this.kill(); return; }
    sn.boost = 3;                                  // et non un boost démesuré
    let max = 2;
    if (sn.length > 200) max++;
    if (sn.length > 600) max++;
    if (sn.length > 1000) max++;
    for (let n = 0; n < max; n++) {
      const o = sn.getRingData(Math.floor(Math.random() * sn.length));
      if (!o || !o.ring) continue;
      const p = LinePart.get();
      R.stage.dm.add(p.sprite, Stage.DP_FX);
      p.color = 0x00FFFF;
      p.x = o.ring.x + (Math.random() * 10 - 5);
      p.y = o.ring.y + (Math.random() * 10 - 5);
      p.timer = 10 + Math.floor(Math.random() * 10);
      const a = o.a + 3.14, sp = Math.random() * 5;
      p.vx = scos(a) * sp;
      p.vy = ssin(a) * sp;
      if (p.sprite) p.sprite.blendMode = 'lighter';
    }
    if (this.timer-- === 0) this.kill();
  }
}
