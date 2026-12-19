// Effets fx/*.hx déclenchés passivement (en mangeant un fruit, en encaissant un coup,
// à la mort). Comme cardfx.js, chaque classe reprend le nom et les constantes du source.
import { mm, scos, ssin, DObj } from './engine.js';
import { Gfx } from './gfx.js';
import { Part } from './part.js';
import { Stage } from './stage.js';
import { R } from './ctx.js';
import * as CFX from './cardfx.js';   // FruitToTarget (livraison de fruit) — cycle runtime sûr

class Fx {
  constructor() { R.game.effects.push(this); }
  update() {}
  kill() {
    const a = R.game.effects;
    const i = a.indexOf(this);
    if (i >= 0) a.splice(i, 1);
  }
  get sn() { return R.game.snake; }
}

// ===== fx/Reduce.hx : rétrécit le serpent de `spc` par image jusqu'à `quant` =====
export class Reduce extends Fx {
  constructor(q, c) { super(); this.quant = q; this.spc = c; }
  update() {
    this.quant -= this.spc;
    const sn = this.sn;
    if (!sn) { this.kill(); return; }
    sn.length -= this.spc;
    if (sn.length < 30 && !sn.dead) sn.length = 30;   // Snake.MINIMUM_LENGTH
    const o = sn.getRingData(sn.length);
    if (o) {
      const p = R.stage.getPart('spark_onde');
      p.x = o.ring.x + Math.floor(Math.random() * 10) - 5;
      p.y = o.ring.y + Math.floor(Math.random() * 10) - 5;
      p.weight = -(0.1 + Math.random() * 0.1);
    }
    if (this.quant <= 0 || sn.length === 30) this.kill();
  }
}

// ===== fx/ShieldBoost.hx : recharge le bouclier de 0.05/image =====
export class ShieldBoost extends Fx {
  constructor(amount = 1.0) { super(); this.timer = amount / 0.05; }
  update() {
    R.game.incShield(0.05);
    if (this.timer-- <= 0) this.kill();
  }
}

// ===== fx/MagicPowder.hx (avec DÉTONATEUR) : nuée d'étincelles poudreuses =====
export class MagicPowder extends Fx {
  constructor(pow) {
    super();
    const sn = R.game.snake;
    const max = pow * 3;
    for (let i = 0; i < max; i++) {
      const p = Part.get();
      p.sprite.setAnim(Gfx.fx.getAnim('spark_dust_pulse'), true);
      R.stage.dm.add(p.sprite, Stage.DP_BG);
      p.launch(Math.random() * 6.28, 0.5 + Math.random() * 5, -(2 + Math.random() * 3));
      p.x = sn ? sn.x : 0; p.y = sn ? sn.y : 0;
      p.weight = 0.1 + Math.random() * 0.3;
      p.ray = 5;
      p.frict = 0.96;
      p.timer = 900 + R.game.seed.random(900);
    }
    this.kill();   // les particules vivent leur vie ; l'effet n'a rien à suivre
  }
}

// ===== fx/Brandy.hx (Poire/Pomme) : le serpent titube, des bulles s'échappent =====
export class Brandy extends Fx {
  constructor() {
    super();
    this.timer = 80;
    this.turn = 0;
    new Reduce(50, 5);
  }
  update() {
    const sn = this.sn;
    if (!sn) { this.kill(); return; }
    this.turn += (R.game.seed.rand() * 2 - 1) * 0.02;
    this.turn *= 0.95;
    sn.angle += this.turn;
    if (R.game.gtimer % 4 === 0) {
      const p = R.stage.getPart('bubble');
      p.x = sn.x + Math.floor(Math.random() * 11) - 5;
      p.y = sn.y + Math.floor(Math.random() * 11) - 8;
      p.weight = -0.2;
      p.vy = -1;
      p.frict = 0.92;
    }
    if (this.timer-- < 0) this.kill();
  }
}

// ===== fx/ShootingStar.hx : une étoile fonce sur les fruits et les attire =====
export class ShootingStar extends Fx {
  static SPEED = 20;
  constructor(fr) {
    super();
    this.mini = Gfx.fx.get(0, 'mini_star');
    this.starDraw = new DObj();
    this.starDraw.x = fr.x; this.starDraw.y = fr.y;
    this.starDraw.draw = (ctx) => {
      const f = this.mini;
      if (f) ctx.drawImage(f.img, f.sx, f.sy, f.sw, f.sh, -f.sw / 2, -f.sh / 2, f.sw, f.sh);
    };
    R.stage.dm.add(this.starDraw, Stage.DP_FX);
    this.trg = null; this.tid = 0;
    this.life = R.game.numCard('SHOOTING_STAR') * 3;
  }
  getTarget() {
    const a = R.game.fruits.filter(f => !f.death && !f.dummy && !f.star);
    if (!a.length) return;
    let best = null, bd = 1e9;
    for (const f of a) {
      const d = Math.hypot(f.x - this.starDraw.x, f.y - this.starDraw.y);
      if (d < bd) { bd = d; best = f; }
    }
    this.trg = best; this.tid = best ? best.initId : 0;
  }
  update() {
    if (this.trg && (this.trg.death || this.trg.dummy || this.tid !== this.trg.initId)) this.trg = null;
    if (!this.trg && this.life > 0) this.getTarget();
    if (!this.trg) { this.kill(); return; }
    let dx = this.trg.x - this.starDraw.x;
    let dy = this.trg.y - this.starDraw.y;
    let dist = Math.hypot(dx, dy);
    if (dist > ShootingStar.SPEED) {
      dx *= ShootingStar.SPEED / dist; dy *= ShootingStar.SPEED / dist;
    } else {
      // atteint : le fruit est marqué et un FruitToTarget INDÉPENDANT l'amène
      // jusqu'au serpent (il vit seul, même après la mort de l'étoile) — sinon le
      // fruit s'arrêtait à mi-chemin quand l'étoile mourait.
      this.life--;
      this.trg.star = true;
      new CFX.FruitToTarget(this.trg, 10, this.sn);
      if (R.game.fruits.length === 0) { this.kill(); return; }
      this.trg = null;
    }
    this.starDraw.x += dx; this.starDraw.y += dy;
    // traînée d'étincelles
    const p = R.stage.getPart('spark_dust');
    p.x = this.starDraw.x; p.y = this.starDraw.y;
    p.weight = 0;
  }
  kill() { if (this.starDraw) this.starDraw.remove(); super.kill(); }
}

// ===== fx/Ankh.hx : à la mort, écran qui blanchit puis résurrection =====
export class Ankh extends Fx {
  constructor() { super(); this.step = 0; this.timer = 0; R.game.ankhActive = true; }
  update() {
    const sn = this.sn;
    R.game._goTimer = 0;   // gèle le décompte de fin tant que l'ankh agit
    if (this.step === 0) {
      // l'écran vire au blanc à mesure que le corps se désagrège
      const q = sn ? sn.queue.length : 0;
      R.game.screenFlash = mm(0, 255 - q * 20, 255) / 255;
      if (sn && sn.queue.length === 0 && R.game.have('ANKH')) this.step++;
    } else if (this.step === 1) {
      if (R.game.have('ANKH') && this.timer++ === 6) this.resurrect();
    }
  }
  resurrect() {
    const c = R.game.getCard('ANKH');
    if (c) c.flipOut();
    R.game.screenFlash = 0;
    if (this.sn) this.sn.init();
    R.game.resurrect();
    this.kill();
  }
  kill() { R.game.ankhActive = false; super.kill(); }
}
