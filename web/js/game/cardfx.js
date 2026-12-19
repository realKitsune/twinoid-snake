// Port des classes fx/*.hx déclenchées par les cartes (Card.onActive / registerAction).
// Chaque effet garde le nom et les constantes du source ; les commentaires renvoient au
// fichier d'origine quand le calcul n'est pas évident.
import { mm, scos, ssin, hMod, DObj, brighten, Element, Rand, BitmapText, mixRainbow } from './engine.js';
import { Gfx } from './gfx.js';
import { Part } from './part.js';
import { Stage } from './stage.js';
import { Fruit } from './fruit.js';
import { Bonus } from './bonus.js';
import { R } from './ctx.js';
import { FX } from './fx.js';
import * as PFX from './passivefx.js';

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

// Effet lié à une carte : meurt quand la carte est retournée (fx/CardFx.hx)
class CardFx extends Fx {
  constructor(card) { super(); this.card = card; }
  update() { if (this.card && !this.card.active) this.kill(); }
}

// ===== fx/IncWidth.hx : élargit l'arène de `ww` px en `t` images =====
export class IncWidth extends Fx {
  constructor(ww, t = 10) { super(); this.timer = t; this.inc = ww / t; this.coef = 0; }
  update() {
    this.coef += this.inc;
    const scroll = Math.trunc(this.coef);
    if (scroll !== 0) { R.stage.incSize(scroll, 0); this.coef -= scroll; }
    if (this.timer-- === 0) this.kill();
  }
}

// ===== fx/AutoIncFrutipower.hx : dérive continue de la frutibarre =====
export class AutoIncFrutipower extends CardFx {
  constructor(card, inc) { super(card); this.inc = inc; this.timer = 0; }
  update() {
    super.update();
    // source : incFrutipower(inc) TOUTES LES 10 IMAGES (et non inc à chaque image :
    // l'ancien portage drainait 10x trop vite, d'où la frutibarre qui chutait à vue d'œil)
    if (++this.timer % 10 === 0) R.game.incFrutipower(this.inc);
  }
}

// ===== fx/AutoIncQueue.hx (HORMONES) : la queue s'allonge toute seule =====
export class AutoIncQueue extends CardFx {
  constructor(card) { super(card); this.acc = 0; }
  update() {
    super.update();
    this.acc += 0.35;
    const n = Math.trunc(this.acc);
    if (n !== 0 && this.sn) { this.sn.incLength(n); this.acc -= n; }
  }
}

// ===== fx/Steroid.hx : mort programmée après 3 min (+1 par ECSTASY) =====
export class Steroid extends CardFx {
  update() {
    const min = 3 + R.game.numCard('ECSTASY');
    if (R.game.getTime() >= min * 60 * 1000) {
      const c = R.game.getCard('STEROID');
      if (c) c.flipOut();
      if (this.sn) this.sn.headCollide();
      this.kill();
      return;
    }
    super.update();
  }
}

// ===== fx/Magnet.hx : attire les fruits dans un rayon, avec l'anneau ondulant =====
export class Magnet extends CardFx {
  constructor(card) {
    super(card);
    // singleton : une seule couche d'aimant même avec plusieurs cartes AIMANT/LASSO.
    // (super() doit être appelé avant tout accès à this — sinon crash au 2e Aimant.)
    if (Magnet.me) { this.dup = true; return; }
    Magnet.me = this;
    this.dec = 0;
    this.layer = new DObj();
    R.stage.dm.add(this.layer, Stage.DP_BG);
  }
  update() {
    super.update();
    if (this.dup) return;                 // effet en double : ne rien faire (le singleton agit)
    const sn = this.sn;
    if (!sn) return;
    const ray = 40 * R.game.numCard('MAGNET') + 20 * R.game.numCard('LASSO');
    for (const fr of R.game.fruits.slice()) {
      if (fr.dummy || fr.z < -3) continue;
      const dx = sn.x - fr.x, dy = sn.y - fr.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < ray && d > 0.01) {
        // FruitToTarget : rapproche le fruit de la tête
        const sp = Math.min(6, d);
        fr.x += (dx / d) * sp;
        fr.y += (dy / d) * sp;
        fr.updatePos();
      }
    }
    // anneau : deux ondulations concentriques
    this.dec = (this.dec + 0.2) % 6.28;
    const g = this.layer.gfx;
    g.clear();
    const max = Math.trunc((Math.PI * ray * 2) / 16) + 1;
    const ec = 6.28 / max;
    for (let i = 0; i < 2; i++) {
      const c = 1 - i * 0.5;
      g.beginFill(0xFFFF66, 0.15);
      if (i === 0) g.lineStyle(1, 0xFFFF88, 0.2);
      for (let k = 0; k < max; k++) {
        const a = (k + 1) * ec;
        const cycle = ssin(a) * 4;
        const dist = ray + ssin(this.dec + cycle) * 8;
        const x = sn.x + scos(a) * dist * c;
        const y = sn.y + ssin(a) * dist * c;
        if (k === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
    }
  }
  kill() { if (this.dup) { super.kill(); return; } if (this.layer) this.layer.remove(); Magnet.me = null; super.kill(); }
}
Magnet.me = null;

// ===== fx/Fog.hx : voile qui masque l'arène =====
export class Fog extends CardFx {
  constructor(card) {
    super(card);
    this.layer = new DObj();
    this.coef = 0;
    R.stage.dm.add(this.layer, Stage.DP_FX);
  }
  update() {
    super.update();
    this.coef = Math.min(this.coef + 0.02, 1);
    const sn = this.sn;
    const g = this.layer.gfx;
    g.clear();
    g.beginFill(0xDDDDDD, 0.55 * this.coef);
    g.drawRect(0, 0, R.stage.width, R.stage.height);
    // trouée autour de la tête ; les Cornes agrandissent le champ de vision
    if (sn) {
      const ray = 32 + R.game.numCard('HORN') * 20;
      g.beginFill(0xDDDDDD, 0);
      g.drawCircle(sn.x, sn.y, ray);
    }
  }
  kill() { if (this.layer) this.layer.remove(); super.kill(); }
}

// ===== DISCO : « Le serpent et la piste clignotent en couleur » =====
// Carte jamais sortie par Motion Twin : aucun source Flash n'existe, seule la ligne du
// carnet d'idées (docs/data.ods, feuille « cards », ligne 157) définit l'effet. Il est
// purement cosmétique — c'est une carte à -1 mojo, la gêne est la lisibilité.
// Le damier est posé en DP_UNDER_FX : au-dessus du sol, sous le serpent et les fruits,
// pour que la piste change de couleur sans noyer les fruits.
export class Disco extends CardFx {
  static BEAT = 8;      // 8 images à 40 fps = 5 changements par seconde
  static BLOCK = 40;    // côté d'un carreau de piste, en pixels
  static STEP = 0.17;   // avance de teinte par temps (nombre premier-ish : le cycle traîne)
  constructor(card) {
    super(card);
    this.timer = -1;
    this.layer = new DObj();
    // 'add' (globalCompositeOperation 'lighter') : les carreaux éclairent le sol au lieu
    // de le recouvrir. En alpha normal, teinte + vert de l'arène = un beige boueux.
    this.layer.blendMode = 'add';
    R.stage.dm.add(this.layer, Stage.DP_UNDER_FX);
  }
  update() {
    super.update();
    // super.update() vient peut-être de nous tuer (carte retournée) : sans ce garde-fou
    // on réappliquerait la teinte au serpent juste après l'avoir rendue.
    if (this.card && !this.card.active) return;
    this.timer++;
    const beat = Math.floor(this.timer / Disco.BEAT);
    const hue = (beat * Disco.STEP) % 1;
    if (this.sn) this.sn.discoHue = hue;
    // le damier s'inverse à chaque temps : c'est ce qui fait « clignoter » la piste
    const g = this.layer.gfx;
    g.clear();
    const bs = Disco.BLOCK;
    const w = R.stage.width, h = R.stage.height;
    for (let y = 0; y * bs < h; y++) {
      for (let x = 0; x * bs < w; x++) {
        const on = ((x + y + beat) & 1) === 0;
        // base noire : mixRainbow rend 60% de la teinte pure, bien saturée — en additif
        // c'est de la lumière colorée, pas un voile.
        g.beginFill(mixRainbow(0x000000, hue + (on ? 0 : 0.5)), on ? 0.55 : 0.10);
        // dernière colonne / dernière ligne rognées : sinon le damier bave sur les murs
        g.drawRect(x * bs, y * bs, Math.min(bs, w - x * bs), Math.min(bs, h - y * bs));
      }
    }
  }
  kill() {
    if (this.sn) this.sn.discoHue = null;
    if (this.layer) this.layer.remove();
    super.kill();
  }
}

// ===== fx/Watch.hx : fige le serpent un instant =====
export class Watch extends Fx {
  constructor() {
    super();
    this.coef = 0;
    this.parc = 0;
    if (this.sn) this.sn.freeze = true;   // fige le serpent pendant le rembobinage
  }
  update() {
    const sn = this.sn, g = R.game;
    if (!sn) { this.kill(); return; }
    this.coef = Math.min(this.coef + 0.01, 1);
    const cc = ssin(this.coef * Math.PI);
    // rembobine le serpent (recule sur sa trace) et le chrono
    this.parc += cc * 2;
    while (this.parc > 0 && sn.trq.length >= 5) { sn.back(); this.parc--; }
    g.gtimer -= 1 + Math.trunc(cc * 5);
    if (g.gtimer < 0) g.gtimer = 0;
    if (this.coef === 1 || sn.trq.length < 5) { sn.freeze = false; this.kill(); }
  }
  kill() { if (this.sn) this.sn.freeze = false; super.kill(); }
}

// ===== fx/Poison.hx : ronge la queue par tranches de 10, de plus en plus vite =====
export class Poison extends Fx {
  constructor() { super(); this.timer = 0; this.cycle = 18 * Poison.MULTI; }
  update() {
    const sn = this.sn;
    if (!sn || sn.dead) { this.kill(); return; }
    if (this.timer++ === Math.trunc(this.cycle / Poison.MULTI)) {
      this.cycle--;
      sn.explode(10);
      new FX.AssBlood(1);
      this.timer = 0;
    }
    if (sn.length <= 0) { this.kill(); R.game.gameover(); }
  }
}
Poison.MULTI = 20;

// ===== fx/Horn.hx : souffle qui écarte la queue de la tête =====
export class Horn extends Fx {
  constructor() { super(); this.coef = 1.0; }
  update() {
    const sn = this.sn;
    if (!sn) { this.kill(); return; }
    this.coef *= 0.95;
    let id = 0;
    for (const p of sn.trq) {
      if (++id < 10) continue;
      const dx = p.x - sn.x, dy = p.y - sn.y;
      const a = Math.atan2(dy, dx);
      const dist = Math.sqrt(dx * dx + dy * dy);
      const lim = 550;
      const speed = Math.max((lim - dist) / lim, 0) * 3 * this.coef;
      p.x += Math.cos(a) * speed;
      p.y += Math.sin(a) * speed;
      const pos = R.stage.clamp(p.x, p.y, 4);
      p.x = pos.x; p.y = pos.y;
    }
    if (this.coef < 0.05) this.kill();
  }
}

// ===== fx/Bomb.hx : bombe posée au hasard, onde de feu en expansion =====
export class Bomb extends Fx {
  constructor() {
    super();
    this.sprite = new DObj();
    this.spr = new Part();       // placeholder pour l'anim
    const p = R.stage.getRandomPos(20, 40);
    this.x = p.x; this.y = p.y;
    this.step = 0;
    this.coef = 0;
    this.ray = 0;
    this.anim = new DObj();
    const el = Part.get();
    el.sprite.setAnim(Gfx.fx.getAnim('bomb'), true);
    el.x = this.x; el.y = this.y;
    el.timer = 100000;
    R.stage.dm.add(el.sprite, Stage.DP_SNAKE);
    this.el = el;
  }
  update() {
    if (this.step === 0) {
      this.coef = Math.min(this.coef + 0.02, 1);
      if (this.coef === 1) { this.step = 1; this.ray = 0; if (this.el) this.el.kill(); }
      return;
    }
    // couronne de flammes qui s'élargit
    this.ray += 6;
    const count = 20;
    const inc = 20 / Math.max(1, this.ray);
    let an = 0;
    for (let i = 0; i < count && an < 6.28; i++) {
      const p = Part.get();
      p.sprite.setAnim(Gfx.fx.getAnim('burn'), false);
      p.sprite.anim.onFinish = () => p.kill();
      const dx = scos(an), dy = ssin(an);
      const sp = (this.ray / 100) * 4;
      p.frict = 0.9;
      p.x = this.x + dx * this.ray;
      p.y = this.y + dy * this.ray;
      p.vx = dx * sp; p.vy = dy * sp;
      R.stage.dm.add(p.sprite, Stage.DP_FX);
      an += inc;
    }
    // les fruits pris dans le souffle explosent
    for (const fr of R.game.fruits.slice()) {
      const d = Math.hypot(fr.x - this.x, fr.y - this.y);
      if (Math.abs(d - this.ray) < 10) fr.kill();
    }
    if (this.ray > Bomb.RAY_MAX) this.kill();
  }
  kill() { if (this.el) this.el.kill(); super.kill(); }
}
Bomb.RAY_MAX = 100;

// ===== fx/Tongue.hx : langue qui gobe les fruits sur sa trajectoire =====
export class Tongue extends Fx {
  constructor() {
    super();
    const sn = R.game.snake;
    if (!sn || sn.tongue) { this.kill(); return; }
    sn.tongue = this;
    this.coef = 0;
    this.layer = new DObj();
    R.stage.dm.add(this.layer, Stage.DP_SNAKE);
  }
  update() {
    const sn = this.sn;
    if (!sn) { this.kill(); return; }
    this.coef = Math.min(this.coef + 0.05, 1);
    const length = ssin(this.coef * 3.14) * Tongue.LENGTH_MAX;
    const ddx = scos(sn.angle) * length;
    const ddy = ssin(sn.angle) * length;
    this.x = sn.x + ddx;
    this.y = sn.y + ddy;

    const max = 4;
    for (let i = 0; i < max; i++) {
      const tc = 1 - i / max;
      for (const fr of R.game.fruits.slice()) {
        const tx = sn.x + ddx * tc, ty = sn.y + ddy * tc;
        if (Math.hypot(tx - fr.x, ty - fr.y) < 14 && fr.z > -1) {
          fr.scoreCoef *= 2;
          sn.eat(fr);
        }
      }
    }
    // trait de la langue
    const g = this.layer.gfx;
    g.clear();
    g.lineStyle(2, 0xE04060, 1);
    g.moveTo(sn.x, sn.y);
    g.lineTo(this.x, this.y);
    if (this.coef === 1) this.kill();
  }
  kill() {
    if (this.sn && this.sn.tongue === this) this.sn.tongue = null;
    if (this.layer) this.layer.remove();
    super.kill();
  }
}
Tongue.LENGTH_MAX = 80;

// ===== fx/Exit.hx : sortie volontaire, encaisse un pourcentage du score =====
export class Exit extends Fx {
  constructor(multi) {
    super();
    this.multi = multi;
    R.game.stopPlay();
    this.timer = 0;
    this.step = 0;
  }
  update() {
    this.timer++;
    const sn = this.sn;
    if (this.step === 0) {
      if (sn) sn.fxGlow(this.timer / 20);
      if (this.timer === 20) {
        if (this.multi != null && sn) {
          R.game.incScore(Math.trunc(R.game.score * this.multi), sn.x, sn.y);
        }
        if (sn) { sn.fxAllSparkDust(); sn.kill(); }
        this.step++;
        this.timer = 0;
      }
    } else if (this.timer > 20) {
      this.kill();
      R.game.startExit();   // déclenche le fondu -> /game/end -> débriefing (pas endGame() seul)
    }
  }
}

// ===== fx/ExploSpawnFruit.hx : gerbe de fruits d'un type donné =====
export class ExploSpawnFruit extends Fx {
  constructor(x, y, type, max) {
    super();
    for (let i = 0; i < max; i++) {
      let rank = R.game.getRandomFruitRank();
      if (type != null) rank = Fruit.getNearest(rank, type);
      const fr = Fruit.get(rank);
      fr.x = x; fr.y = y;
      // seed (pas Math.random) : les fruits font partie du gameplay -> doit être
      // déterministe pour que les replays reproduisent la partie à l'identique.
      const a = R.game.seed.rand() * 6.28;
      fr.launch(a, 2 + R.game.seed.rand() * 3, -3);
      fr.updatePos();
    }
    this.kill();
  }
}

// ===== fx/Retro.hx (GALAXY, action) : rembobine le chrono à toute vitesse jusqu'à 0 =====
export class Retro extends Fx {
  update() {
    R.game.gtimer -= 20;
    if (R.game.gtimer <= 0) { R.game.gtimer = 0; this.kill(); }
  }
}

// ===== fx/BlackHole.hx : aspire tous les fruits vers un point =====
export class BlackHole extends Fx {
  constructor() {
    super();
    BlackHole.ACTIVE = true;
    const p = R.stage.getRandomPos(30, 40);
    this.x = p.x; this.y = p.y;
    this.timer = 120;
    this.layer = new DObj();
    R.stage.dm.add(this.layer, Stage.DP_UNDER_FX);
  }
  update() {
    for (const fr of R.game.fruits.slice()) {
      const dx = this.x - fr.x, dy = this.y - fr.y;
      const d = Math.hypot(dx, dy);
      if (d > 1) { fr.x += dx / d * 3; fr.y += dy / d * 3; fr.updatePos(); }
    }
    const g = this.layer.gfx;
    g.clear();
    const r = 10 + ssin(this.timer * 0.2) * 3;
    g.beginFill(0x110022, 0.85);
    g.drawCircle(this.x, this.y, r);
    if (this.timer-- <= 0) this.kill();
  }
  kill() { BlackHole.ACTIVE = false; if (this.layer) this.layer.remove(); super.kill(); }
}
BlackHole.ACTIVE = false;

// ===== fx/Seer.hx (CRYSTAL_BALL) : montre les prochaines positions d'apparition (ondes) =====
export class Seer extends CardFx {
  constructor(card) { super(card); Seer.LIST.push(this); }
  update() {
    super.update();
    if (Seer.LIST[0] !== this) return;         // une seule instance dessine (nb d'ondes = nb de cartes)
    const g = R.game;
    if (g.gtimer % 12 !== 0) return;
    let id = 0;
    for (const pos of g.nextPos) {
      const p = R.stage.getPart('onde_slow', Stage.DP_BG);
      p.x = pos.x; p.y = pos.y;
      p.sprite.alpha = 1 / (id + 1);
      p.updatePos();
      if (++id === Seer.LIST.length) break;
    }
  }
  kill() { const i = Seer.LIST.indexOf(this); if (i >= 0) Seer.LIST.splice(i, 1); super.kill(); }
}
Seer.LIST = [];

// ===== fx/FruitJump.hx (POTION_PINK) : les fruits AU SOL sautillent (1/20 toutes les 4 img).
// Un fruit déjà en l'air (z != 0) n'est pas relancé -> il retombe avant de resauter. =====
export class FruitJump extends CardFx {
  update() {
    super.update();
    const g = R.game;
    if (g.gtimer % 4 !== 0) return;
    for (const fr of g.fruits) {
      if (fr.z === 0 && !fr.dummy && g.seed.random(20) === 0) {
        fr.launch(g.seed.rand() * 6.28, g.seed.rand() * 5, -(1 + g.seed.rand() * 3));
      }
    }
  }
}

// ===== fx/Closer.hx (PARANOIA) : l'arène se resserre lentement =====
export class Closer extends CardFx {
  constructor(card) { super(card); this.acc = 0; }
  update() {
    super.update();
    this.acc += 0.04;
    if (this.acc >= 1) { R.stage.incSize(-1, 0); this.acc -= 1; }
  }
}

// ===== fx/Globe.hx : chaque tour complet du serpent avance/recule le chrono de 50 images
// (sens horaire = +, antihoraire = -). Tourner sur soi manipule donc le temps. =====
export class Globe extends CardFx {
  constructor(card) { super(card); this.angle = this.sn ? this.sn.angle : 0; this.sum = 0; }
  update() {
    super.update();
    const sn = this.sn; if (!sn) return;
    let da = sn.angle - this.angle;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    this.angle = sn.angle;
    this.sum += da;
    const lim = 6.28;
    if (this.sum > lim) { this.sum -= lim; this._incTime(1); }
    if (this.sum <= -lim) { this.sum += lim; this._incTime(-1); }
  }
  _incTime(inc) {
    R.game.gtimer += 50 * inc;
    if (R.game.gtimer < 0) R.game.gtimer = 0;
    if (this.card) this.card.fxUse();
  }
}

// ===== fx/Fertilizer.hx : plus de fruits en même temps =====
export class Fertilizer extends CardFx {
  constructor(card) { super(card); R.game.fruitMax = (R.game.fruitMax || 8) + 4; }
  kill() { R.game.fruitMax = Math.max(1, (R.game.fruitMax || 12) - 4); super.kill(); }
}

// ===== fx/Chrono.hx : déclenche `f` après `n` images =====
export class Chrono extends CardFx {
  constructor(card, n, f) { super(card); this.timer = n; this.f = f; }
  update() {
    super.update();
    if (this.timer-- <= 0) { this.f(); this.kill(); }
  }
}

// ===== fx/Ghost.hx : traverse sa propre queue un moment =====
export class Ghost extends Fx {
  constructor() {
    super();
    this.timer = 150;
    if (this.sn) this.sn.invicible = true;
  }
  update() { if (this.timer-- <= 0) this.kill(); }
  kill() { if (this.sn) this.sn.invicible = false; super.kill(); }
}

// ===== fx/Invisibility.hx : Pot. bleue — le serpent devient intouchable 10s
// après s'être mordu la queue (palette bleue + traînée d'étincelles + shake) =====
export class Invisibility extends Fx {
  constructor() {
    super();
    if (this.sn) { this.sn.invicible = true; this.sn.setPalette(1); }
    this.timer = 400;               // 10 s à 40 fps
    R.game.shake(0, 8);
  }
  update() {
    const sn = this.sn;
    if (!sn || sn.length === 0) return;
    for (let i = 0; i < 2; i++) {
      const r = sn.getRingData(Math.random() * sn.length).ring;
      const p = Part.get();
      p.sprite.setAnim(Gfx.fx.getAnim('spark_dust_pulse'), true);
      R.stage.dm.add(p.sprite, Stage.DP_FX);
      p.x = r.x + (Math.random() * 6 - 3);
      p.y = r.y + (Math.random() * 6 - 3);
      p.z = -4;
      p.weight = 0.1;
      p.ray = 4;
      p.frict = 0.9;
      p.timer = 30;
    }
    if (this.timer < 60) {          // clignotement de fin d'immunité
      const blink = 3;
      sn.setPalette((this.timer % (blink * 2) < blink) ? 0 : 1);
    }
    if (this.timer-- === 0) this.kill();
  }
  kill() {
    if (this.sn) { this.sn.invicible = false; this.sn.setPalette(0); }
    super.kill();
  }
}

// ===== fx/Training.hx : mode entraînement, pas de score =====
export class Training extends Fx {
  constructor() { super(); R.game.training = true; }
}

// ===== fx/Bounty.hx : 3 « primes » remplacent les cartes de droite. Chacune affiche un
// fruit à gober : le bon fruit rapporte un gros score, sans jamais rétrécir l'arène. =====
function getCardPos(id) {
  const CW = 43, CH = 62, ecy = 6, MCW = 400, MCH = 210;
  const my = Math.floor((MCH - (3 * CH + 2 * ecy)) * 0.5);
  const sens = Math.floor(id / 3) * 2 - 1;         // ids 0-2 gauche, 3-5 droite
  const ww = MCW * 0.5;
  const x = ww + (ww - (6 + CW * 0.5)) * sens;
  const y = my + CH * 0.5 + (id % 3) * (CH + ecy);
  return { x: Math.floor(x), y: Math.floor(y) };
}
export class Bounty extends CardFx {
  constructor(card) {
    super(card);
    this.timer = null;
    this.board = new DObj();
    R.game.dm.add(this.board, 2 /* Game.DP_INTER */);
    this.slots = [];
    for (let i = 0; i < 3; i++) {
      const p = getCardPos(3 + i);                 // colonne de droite
      const el = new Element();
      el.setAlign(0.5, 0.5);
      el.drawFrame(Gfx.main.get(0, 'prime'));
      el.x = p.x; el.y = p.y;
      const fruit = new Element();
      fruit.setAlign(0.5, 0.5);
      fruit.y = -2;
      el.addChild(fruit);
      this.board.addChild(el);
      const slot = { el, fruit, data: null };
      this.slots.push(slot);
      this.majBounty(slot);
    }
  }
  majBounty(slot) {
    const rank = R.game.getRandomFruitRank();
    slot.data = Fruit.getData(rank);
    slot.fruit.drawFrame(Gfx.fruits.get(Fruit.getId(rank), 'main'));
    slot.fruit.visible = true;
  }
  update() {
    super.update();
    if (this.timer == null) return;
    if (this.timer-- < 0) {
      for (const sl of this.slots) { this.majBounty(sl); new FX.Flash(sl.el); }
      this.timer = null;
    }
  }
  // appelé quand le serpent gobe un fruit : si son rang correspond à une prime, gros score
  onEat(fr) {
    let max = 0;
    for (const sl of this.slots) if (sl.fruit.visible) max++;
    for (const sl of this.slots) {
      if (!sl.fruit.visible || !fr.data || fr.data.rank !== sl.data.rank) continue;
      sl.fruit.visible = false;
      const score = Math.trunc(16000 * Math.pow(2, 3 - max));
      max--;
      R.game.incScore(score, sl.el.x - R.stage.root.x, sl.el.y - R.stage.root.y);
      this.timer = max === 0 ? 20 : 1600;
      break;
    }
  }
  kill() {
    super.kill();
    if (this.board) this.board.remove();
  }
}

// ===== fx/Soup.hx / Sponge.hx / MagicHat.hx / Dijonctours.hx =====
// Effets ponctuels : une gerbe de fruits ou de bonus, avec leur visuel propre.
export class Soup extends Fx {
  constructor() {
    super();
    const sn = R.game.snake;
    if (sn) new ExploSpawnFruit(sn.x, sn.y, null, 8);
    this.kill();
  }
}
// ===== fx/Sponge.hx (Éponge) : efface TOUS les fruits du terrain (mousse de savon) =====
export class Sponge extends Fx {
  constructor() {
    super();
    for (const fr of R.game.fruits.slice()) {
      const ray = fr.getRay() * 0.25;
      for (let i = 0; i < 4; i++) {
        const p = R.stage.getPart('soap');
        p.x = fr.x + (Math.random() * 2 - 1) * ray;
        p.y = fr.y + (Math.random() * 2 - 1) * ray;
        if (p.setSleep) p.setSleep(i * 2);
        if (p.randMirror) p.randMirror();
        p.updatePos();
      }
      fr.kill();
    }
    this.kill();
  }
}
// ===== fx/MagicHat.hx (Magicien) : rassemble tous les fruits au centre de l'arène =====
export class MagicHat extends Fx {
  constructor() {
    super();
    const g = R.game, st = R.stage;
    let ex = st.width >> 1, ey = st.height >> 1;
    const chaos = 10;
    this.list = [];
    for (const fr of g.fruits) {
      ex += g.seed.random(chaos * 2) - chaos;
      ey += g.seed.random(chaos * 2) - chaos;
      const dist = Math.hypot(ex - fr.x, ey - fr.y) || 1;
      this.list.push({ fr, fid: fr.initId, sx: fr.x, sy: fr.y, tx: ex, ty: ey,
        c: 0, spc: Math.min(0.2, 7 / dist) * (0.8 + g.seed.rand() * 0.2), z: 12 + dist / 5 });
    }
  }
  update() {
    for (const o of this.list.slice()) {
      if (o.fr.initId !== o.fid || o.fr.death) { this.list.splice(this.list.indexOf(o), 1); continue; }
      o.c = Math.min(o.c + o.spc, 1);
      o.fr.x = o.sx + (o.tx - o.sx) * o.c;
      o.fr.y = o.sy + (o.ty - o.sy) * o.c;
      o.fr.z = -ssin(o.c * Math.PI) * o.z;
      o.fr.updatePos();
      if (o.c >= 1) this.list.splice(this.list.indexOf(o), 1);
    }
    if (this.list.length === 0) this.kill();
  }
}
export class Dijonctours extends Fx {
  constructor() {
    super();
    // coupe court : tous les fruits présents sont encaissés
    const sn = R.game.snake;
    for (const fr of R.game.fruits.slice()) if (sn) sn.eat(fr);
    this.kill();
  }
}

// ===== fx/TennisBall.hx : balle qui rebondit et double les fruits touchés =====
export class TennisBall extends Fx {
  static SPEED = 6;
  constructor(n = 0) {
    super();
    const sn = R.game.snake;
    this.ball = Part.get();
    this.ball.sprite.setAnim(Gfx.fx.getAnim('tennis_ball'), true);
    R.stage.dm.add(this.ball.sprite, Stage.DP_FX);
    this.ball.x = sn ? sn.x : 50;
    this.ball.y = sn ? sn.y : 50;
    this.ball.z = -(3 + n * 3);
    this.ball.launch((sn ? sn.angle : 0) + (R.game.seed.rand() * 2 - 1) * (0.1 + n * 0.2),
      TennisBall.SPEED, -2);
    this.ball.weight = 0.2;
    this.ball.frictBounceZ = 0.82;
    this.ball.frictBounceXY = 0.95;
    this.ball.ray = 2;
    this.ball.timer = 100000;
    this.ball.dropShade();
    this.timer = 30;
  }
  update() {
    const b = this.ball, sn = this.sn;
    // rebond sur un fruit : la balle repart, le fruit s'illumine et file vers la tête
    for (const fr of R.game.fruits.slice()) {
      if (fr.hitTest2({ x: b.x - 2, y: b.y - 2, w: 2, h: 2 }, b.z)) { this.bounceFruit(fr); break; }
    }
    // rebond sur un smiley (combo Balle + Smiley)
    for (const sm of Smiley.list) {
      const dx = b.x - sm.sprite.x, dy = b.y - sm.sprite.y;
      const dif = 13 - Math.hypot(dx, dy);        // Smiley.RAY = 13
      if (dif > 0) {
        let a = Math.atan2(dy, dx) + (R.game.seed.rand() * 2 - 1) * 0.1;
        b.x += scos(a) * dif; b.y += ssin(a) * dif;
        b.launch(a, TennisBall.SPEED, -2);
        sm.collide?.();
      }
    }
    const speed = Math.hypot(b.vx, b.vy);
    if (speed < 2) {
      if (this.timer-- === 0) { this.kill(); return; }
      b.sprite.visible = this.timer % 8 < 4;
    } else {
      this.timer = 30;
      b.sprite.visible = true;
    }
    if (b.shade) b.shade.visible = b.sprite.visible;
  }
  bounceFruit(fr) {
    const b = this.ball, sn = this.sn;
    const a = Math.atan2(b.x - fr.x, b.y - fr.y);
    b.launch(a, TennisBall.SPEED, -2);
    if (b.vz < -2) b.vz = -2;
    const p = R.stage.getPart('onde');
    p.x = fr.x; p.y = fr.y;
    fr.light = true;
    if (sn) {   // FruitToTarget : le fruit fonce vers la tête
      const dx = sn.x - fr.x, dy = sn.y - fr.y, d = Math.hypot(dx, dy) || 1;
      const sp = Math.min(10, d);
      fr.x += dx / d * sp; fr.y += dy / d * sp; fr.updatePos();
    }
  }
  kill() { if (this.ball) this.ball.kill(); super.kill(); }
}
// ===== fx/FruitPath.hx (KAZOO) : chapelet de fruits devant le serpent =====
export class FruitPath extends Fx {
  constructor(x, y, angle, rank, ec) {
    super();
    for (let i = 1; i <= 8; i++) {
      const fr = Fruit.get(rank);
      fr.x = x + scos(angle) * i * (ec + 8);
      fr.y = y + ssin(angle) * i * (ec + 8);
      const p = R.stage.clamp(fr.x, fr.y, 8);
      fr.x = p.x; fr.y = p.y;
      fr.updatePos();
    }
    this.kill();
  }
}

// ===== fx/Fluid.hx (GALAXY, passif) : les fruits dérivent =====
export class Fluid extends CardFx {
  update() {
    super.update();
    for (const fr of R.game.fruits) {
      fr.x += scos(R.game.gtimer * 0.02 + fr.y * 0.1) * 0.4;
      const p = R.stage.clamp(fr.x, fr.y, 6);
      fr.x = p.x;
      fr.updatePos();
    }
  }
}

// ===== fx/Roller.hx : no-op. Le vrai effet (double poussée) est un test passif
// `have('ROLLER')` déjà présent dans Snake.move ; la classe d'origine est vide. =====

// ===== fx/Broom.hx : efface progressivement le sang du sol =====
export class Broom extends CardFx {
  constructor(card) { super(card); this.timer = 0; }
  update() {
    super.update();
    if (this.timer++ % 5 === 0) R.stage.fadeGore(10);
  }
}

// ===== fx/Funnel.hx : au-delà de 12 fruits (6 avec Savon), aspire tout vers la tête =====
export class Funnel extends CardFx {
  update() {
    super.update();
    const sn = this.sn;
    if (!sn) return;
    const a = R.game.fruits.filter(fr => !fr.dummy);
    let max = 12;
    if (R.game.have('SOAP')) max >>= 1;
    if (a.length >= max) {
      this.card.fxUse();
      for (const fr of a) {
        const dx = sn.x - fr.x, dy = sn.y - fr.y, d = Math.hypot(dx, dy) || 1;
        const sp = Math.min(8, d);
        fr.x += dx / d * sp; fr.y += dy / d * sp;
        fr.updatePos();
      }
    }
  }
}

// ===== fx/Pin.hx : des épingles jalonnent le corps ; -0.05 frutipower/10 images =====
export class Pin extends CardFx {
  constructor(card) { super(card); this.pins = []; this.timer = 0; }
  update() {
    this.timer++;
    const sn = this.sn;
    if (!sn) { super.update(); return; }
    const seed = new Rand(R.game.seedNum);
    let n = 30, id = 0;
    while (n < sn.length) {
      if (id === this.pins.length) {
        const sp = new Element();
        sp.setAlign(0.5, 0.5);
        sp.drawFrame(Gfx.fx.get(Math.floor(Math.random() * 2), 'pin'));
        R.stage.dm.add(sp, Stage.DP_SNAKE);
        this.pins.push(sp);
      }
      const sp = this.pins[id];
      const o = sn.getRingData(n);
      sp.x = Math.round(o.ring.x);
      sp.y = Math.round(o.ring.y - o.ring.size * 3);
      sp.visible = sn.isRingIn(o.ring);
      id++;
      n += 10 + seed.random(50);
    }
    while (this.pins.length > id) this.pins.pop().remove();
    if (this.timer % 10 === 0) R.game.incFrutipower(-0.05);
    super.update();
  }
  kill() { while (this.pins.length) this.pins.pop().remove(); super.kill(); }
}

// ===== fx/PinkRibbon.hx : un ruban traîne à la queue et attire fruits/bonus =====
export class PinkRibbon extends CardFx {
  constructor(card) {
    super(card);
    this.ribbon = new Element();
    this.ribbon.setAlign(0.5, 0.5);
    this.ribbon.drawFrame(Gfx.fx.get(0, 'pink_ribbon'));
    R.stage.dm.add(this.ribbon, Stage.DP_SNAKE);
  }
  update() {
    super.update();
    const sn = this.sn;
    if (!sn) return;
    const o = sn.getRingData(sn.length - 10);
    this.ribbon.visible = sn.isRingIn(o.ring);
    this.ribbon.x = o.ring.x;
    this.ribbon.y = o.ring.y;
    this.ribbon.rotation = o.a + Math.PI / 2;
    this.ribbon.scaleX = this.ribbon.scaleY = 0.75 * o.ring.size;
    // attire les fruits/bonus dans son rayon. Pour les FRUITS on lance un FruitToTarget
    // (effet persistant qui livre le fruit jusqu'à la tête) au lieu de le pousser seulement
    // tant qu'il est dans le rayon — sinon il est lâché en vol et jamais ramassé.
    const ray = 10 * this.ribbon.scaleX;
    for (const fr of R.game.fruits.slice()) {
      if (fr.dummy) continue;   // déjà en cours de livraison
      if (Math.abs(fr.x - this.ribbon.x) < ray && Math.abs(fr.y - this.ribbon.y) < ray) {
        R.game.have('PINK_RIBBON', true);
        new FruitToTarget(fr, 10, sn);
      }
    }
    for (const b of R.game.bonus.slice()) {
      if (Math.abs(b.x - this.ribbon.x) < ray && Math.abs(b.y - this.ribbon.y) < ray) b.trig();
    }
  }
  kill() { if (this.ribbon) this.ribbon.remove(); super.kill(); }
}

// ===== fx/FruitToTarget.hx : aimante un fruit jusqu'à une cible (Ruban) puis le libère =====
export class FruitToTarget extends Fx {
  constructor(fr, sp, trg) {
    super();
    this.fruit = fr; this.fid = fr.initId; this.speed = sp; this.trg = trg;
    fr.dummy = true;                          // ignoré ailleurs le temps de la livraison
  }
  update() {
    const fr = this.fruit;
    if (fr.initId !== this.fid) { this.kill(); return; }
    if (fr.z < -1) return;                     // attend qu'il touche le sol
    fr.vz = 0; fr.z = 0;
    const dx = this.trg.x - fr.x, dy = this.trg.y - fr.y;
    const a = Math.atan2(dy, dx);
    const dist = Math.hypot(dx, dy);
    if (dist < this.speed) { this.speed = dist; fr.dummy = false; this.kill(); }
    fr.x += scos(a) * this.speed;
    fr.y += ssin(a) * this.speed;
    fr.updatePos();
  }
}

// ===== fx/Smiley.hx : un smiley posé dans l'arène sert d'obstacle mortel =====
export class Smiley extends Fx {
  static list = [];
  constructor(card) {
    super();
    Smiley.list.push(this);
    this.card = card;
    this.sprite = new Element();
    this.sprite.setAlign(0.5, 0.5);
    this.sprite.drawFrame(Gfx.fx.get(0, 'smiley'));
    R.stage.dm.add(this.sprite, Stage.DP_FRUITS);
    let pos;
    do { pos = R.stage.getRandomPos(40, 40, 15); }
    while (R.game.gtimer < 100 && this.sn && Math.abs(pos.y - this.sn.y) < 30 && pos.x < 150);
    this.sprite.x = pos.x; this.sprite.y = pos.y;
    this.obs = R.game.addObstacle(pos.x, pos.y, 13, () => new FX.Flash(this.sprite, 0.1));
  }
  update() { if (this.card && !this.card.active) this.kill(); }
  kill() {
    const i = Smiley.list.indexOf(this);
    if (i >= 0) Smiley.list.splice(i, 1);
    if (this.sprite) this.sprite.remove();
    if (this.obs) R.game.removeObstacle(this.obs);
    super.kill();
  }
}

// ===== fx/Blender.hx : rapproche les fruits de même rang, les fusionne (évolution) =====
export class Blender extends CardFx {
  update() {
    super.update();
    const byRank = [];
    for (const fr of R.game.fruits.slice()) {
      const r = fr.data.rank;
      const fr2 = byRank[r];
      if (fr2 == null) { byRank[r] = fr; continue; }
      byRank[r] = null;
      if (fr.z < -5 || fr2.z < -5 || Math.abs(fr.vy) > 1 || Math.abs(fr2.vy) > 1) continue;
      const dx = fr2.x - fr.x, dy = fr2.y - fr.y;
      const a = Math.atan2(dy, dx), speed = 3;
      const vx = Math.cos(a) * speed, vy = Math.sin(a) * speed;
      fr.x += vx; fr.y += vy; fr2.x -= vx; fr2.y -= vy;
      fr.updatePos(); fr2.updatePos();
      if (Math.abs(dx) + Math.abs(dy) < 5) { fr2.kill(); fr.evolve(12); this.card.fxUse(); }
    }
  }
}

// ===== fx/Flag.hx : on parie le score courant ; il faut le doubler avant de mourir =====
// (sinon la carte encaisse la mise). Le nombre affiché sur la carte est simplifié ici.
export class Flag extends CardFx {
  constructor(card) { super(card); Flag.me = this; this.step = 0; this.bet = 0; }
  doBet() {
    this.bet = R.game.score;
    this.step = 1;
    this.card.fxUse();
    this.card._flagBet = true;   // empêche de re-parier
    this.card.flagActive = true; // affiche le compteur sur la carte
  }
  update() {
    super.update();
    if (this.step === 1) {
      const sc = 2 * this.bet - R.game.score;   // points restants à marquer pour gagner le pari
      this.card.flagScore = sc;
      if (sc < 0) {                 // pari perdu : on encaisse la mise
        this.card.flagActive = false;
        this.card.flipOut();
        this.card.cash(this.bet);
        this.kill();
      }
    }
  }
  kill() { if (this.card) this.card.flagActive = false; Flag.me = null; super.kill(); }
}
Flag.me = null;

// ===== fx/Rune.hx : une rune apparaît au sol après un décompte ; l'atteindre donne
// un bonus selon son type (0 vitamine/+frutipower, 1 svelte/rétrécit, 2 forte/score,
// 3 flore/fait évoluer les fruits), puis elle réapparaît ailleurs. =====
export class Rune extends CardFx {
  static LIST = [];
  static COLORS = [0xec5e60, 0x4d7afd, 0xe34d02, 0x9b00f4];
  constructor(card, type) {
    super(card);
    this.type = type;
    this.count = 10;
    this.step = 0;
    this.rune = new Element();
    this.rune.setAlign(0.5, 0.5);
    this.rune.drawFrame(Gfx.fx.get(type, 'runes'));
    this.rune.visible = false;
    R.stage.dm.add(this.rune, Stage.DP_RELIEF);
    const p = this.freePos();
    this.rune.x = p.x; this.rune.y = p.y;
    Rune.LIST.push(this);
  }
  freePos() {
    for (let g = 0; g < 40; g++) {
      const p = R.stage.getRandomPos(12);
      let ok = true;
      for (const o of Rune.LIST) {
        if (Math.hypot(o.rune.x - p.x, o.rune.y - p.y) < 20) { ok = false; break; }
      }
      if (ok) return p;
    }
    return R.stage.getRandomPos(12);
  }
  update() {
    super.update();
    const sn = this.sn;
    if (!sn) return;
    if (this.step === 0) {
      if (R.game.have('PICK_AXE')) this.count--;
      if (this.count-- <= 0) { this.rune.visible = true; this.step = 1; }
    } else if (this.step === 1) {
      if (Math.hypot(sn.x - this.rune.x, sn.y - this.rune.y) < 20) this.grab();
    }
  }
  grab() {
    this.rune.visible = false;
    this.step = 0;
    const g = R.game, seed = g.seed;
    switch (this.type) {
      case 0: g.incFrutipower(3); this.count = seed.random(800) + 800; break;
      case 1: new PFX.Reduce(20, 2); this.count = seed.random(300) + 300; break;
      case 2: {
        let sc = 500 + g.numCard('SCISSOR') * 100;
        if (g.have('BIG_SCISSOR')) sc *= 2;
        g.incScore(sc, this.rune.x, this.rune.y);
        this.count = seed.random(100) + 100; break;
      }
      case 3:
        for (const f of g.fruits.slice()) f.evolve((g.have('PIN') ? 12 : 3) + seed.random(2));
        this.count = seed.random(100) + 100; break;
    }
    // gerbe de croix colorées + repositionnement
    for (let i = 0; i < 32; i++) {
      const speed = Math.random() * 3, an = i * 6.28 / 32;
      const p = Part.get();
      p.sprite.drawFrame(Gfx.fx.get(0, 'cross'));
      R.stage.dm.add(p.sprite, Stage.DP_UNDER_FX);
      p.vx = scos(an) * speed; p.vy = ssin(an) * speed; p.vz = -Math.random() * 3;
      p.x = this.rune.x + p.vx * 2; p.y = this.rune.y + p.vy * 2;
      p.frict = 0.92; p.sleep = Math.floor(Math.random() * 6);
      p.timer = 10 + Math.floor(Math.random() * 20);
      p.weight = (0.5 + Math.random()) * 0.25; p.ray = 1;
      p.setColor?.(Rune.COLORS[this.type]);
      p.updatePos();
    }
    const np = this.freePos();
    this.rune.x = np.x; this.rune.y = np.y;
  }
  kill() {
    const i = Rune.LIST.indexOf(this);
    if (i >= 0) Rune.LIST.splice(i, 1);
    if (this.rune) this.rune.remove();
    super.kill();
  }
}

// ===== fx/BlackSnake.hx (REGLISSE) : un serpent noir autonome traque le fruit le plus
// proche et le dévore en divisant sa valeur par deux ; il meurt contre un mur. =====
export class BlackSnake extends Fx {
  static RAY = 4;
  static TURN = 0.08;
  constructor(card) {
    super();
    this.card = card;
    this.x = R.stage.width - 20;
    this.y = R.stage.height * 0.5;
    this.trq = [];
    this.queue = [];
    this.speed = 1.5;
    this.an = -3.14;
    this.length = 50;
    this.trgRank = -1;
    this.mcq = new DObj();
    R.stage.dm.add(this.mcq, Stage.DP_SNAKE);
  }
  update() {
    let trg = this.getTarget() || this.seekTarget();
    if (trg) {
      const ta = Math.atan2(trg.y - this.y, trg.x - this.x);
      const da = hMod(ta - this.an, 3.14);
      if (da > BlackSnake.TURN) this.an += BlackSnake.TURN;
      if (da < -BlackSnake.TURN) this.an -= BlackSnake.TURN;
    }
    this.x += scos(this.an) * this.speed;
    this.y += ssin(this.an) * this.speed;
    this.trq.unshift({ x: this.x, y: this.y });
    if (this.trq.length > 50) this.trq.pop();
    this.testCols();
    this.draw();
    if (this.card && !this.card.active) this.vanish();
  }
  buildQueue() {
    this.queue = [];
    let parc = 0, id = 0, cur = this.trq[0];
    while (true) {
      const p = this.trq[id];
      let nx = p.x, ny = p.y;
      const dx = cur.x - p.x, dy = cur.y - p.y;
      const dist = Math.hypot(dx, dy);
      if (parc + dist > this.length) {
        const coef = (this.length - parc) / (dist || 1);
        nx = cur.x - coef * dx; ny = cur.y - coef * dy;
      }
      parc += dist;
      this.queue.push({ x: nx, y: ny, size: 1, pos: parc });
      cur = p;
      id += 3;
      if (id >= this.trq.length || parc >= this.length) break;
    }

    // HEIGHT (BlackSnake.hx) : chaque anneau se soulève jusqu'à 8 px quand il passe près
    // du corps du joueur — c'est ce qui fait grimper le serpent noir par-dessus la queue
    // au lieu de la traverser à plat. Bloc absent du portage initial.
    const LIM = 10;
    const ref = this.queue[Math.floor(this.queue.length * 0.5)];
    const near = [];
    if (ref && this.sn && this.sn.queue) {
      for (const q of this.sn.queue) {
        if (Math.hypot(q.x - ref.x, q.y - ref.y) < this.length * 0.5) near.push(q);
      }
    }
    for (const q of this.queue) {
      let dist = LIM;
      for (const q2 of near) {
        const n = Math.hypot(q2.x - q.x, q2.y - q.y);
        if (n < dist) dist = n;
      }
      q.y -= ssin((1 - dist / LIM) * 1.57) * 8;
    }
  }
  draw() {
    this.buildQueue();
    const g = this.mcq.gfx;
    g.clear();
    if (this.queue.length === 0) return;
    for (let i = 0; i < 2; i++) {
      const dy = i === 1 ? -1.5 : 0;
      g.lineStyle(i === 1 ? 1 : 5, i === 1 ? 0x555555 : 0);
      g.moveTo(this.queue[0].x, this.queue[0].y + dy);
      for (let k = 1; k < this.queue.length; k++) g.lineTo(this.queue[k].x, this.queue[k].y + dy);
    }
  }
  testCols() {
    for (const fr of R.game.fruits.slice()) {
      if (fr.hitTest(this.x, this.y, 4)) {
        fr.scoreCoef *= 0.5; fr.calCoef *= 0.5; fr.vitCoef *= 0.5;
        new FX.Eaten(fr, this);      // le fruit file vers le serpent noir, pas vers le joueur
        fr.kill();
      }
    }
    if (!R.stage.isIn(this.x, this.y, BlackSnake.RAY)) this.death();
  }
  getTarget() { return R.game.fruits.find(fr => fr.data.rank === this.trgRank) || null; }
  seekTarget() {
    let min = 1e9, best = null;
    for (const fr of R.game.fruits) {
      const d = Math.hypot(this.x - fr.x, this.y - fr.y);
      if (d < min) { min = d; best = fr; this.trgRank = fr.data.rank; }
    }
    return best;
  }
  death() { if (this.card && this.card.active) this.card.flip(); }
  vanish() {
    for (const q of this.queue) {
      for (let i = 0; i < 4; i++) {
        const p = Part.get();
        p.sprite.gfx.clear();
        p.sprite.graphics.beginFill(0);
        p.sprite.graphics.drawCircle(0, 0, 2 + Math.random() * 2);
        p.weight = -Math.random() * 0.3; p.frict = 0.95;
        p.x = q.x + Math.random() * 8; p.y = q.y + Math.random() * 8;
        p.fadeType = 1; p.timer = 10 + Math.floor(Math.random() * 10); p.fadeLimit = 7;
        p.sleep = i;
        R.stage.dm.add(p.sprite, Stage.DP_FX);
      }
    }
    this.kill();
  }
  kill() { if (this.mcq) this.mcq.remove(); super.kill(); }
}

// ===== fx/Scanner.hx : viseur sur le fruit le plus proche — cadre quadrillé, score
// calculé et 3 barres de stats (vitalité / calories / stamina). Le nom du fruit du
// source n'est pas repris : l'arène n'embarque qu'une police de chiffres, pas de
// lettres (elles vivent dans l'UI navigateur, chargée séparément). =====
export class Scanner extends CardFx {
  constructor(card) {
    super(card);
    this.layer = new DObj();
    R.stage.dm.add(this.layer, Stage.DP_FX);
    this.scoreTxt = new BitmapText(Gfx.fontD);
    this.scoreTxt.tint = { coef: 1, color: 0xFFFFFF };
    const self = this;
    this.layer.draw = function (ctx) { self.render(ctx); };
  }
  update() { super.update(); this.fr = this.sn ? this.sn.getNearestFruit() : null; }
  render(ctx) {
    const fr = this.fr;
    if (!fr) return;
    // cadre autour du fruit (fr.box est en coordonnées locales, +2 de marge)
    const b = fr.box;
    let rx = fr.x + b.x - 2, ry = fr.y + b.y - 2, rw = b.w + 4, rh = b.h + 4;
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(rx) + 0.5, Math.round(ry) + 0.5, Math.round(rw), Math.round(rh));
    // quadrillage interne
    ctx.globalAlpha = 0.15;
    const ec = 3;
    ctx.beginPath();
    for (let x = 0; x < rw / ec; x++) { const px = Math.round(rx + x * ec) + 0.5; ctx.moveTo(px, ry); ctx.lineTo(px, ry + rh); }
    for (let y = 0; y < rh / ec; y++) { const py = Math.round(ry + y * ec) + 0.5; ctx.moveTo(rx, py); ctx.lineTo(rx + rw, py); }
    ctx.stroke();
    ctx.restore();

    // score estimé (moyenne du rang × score × 0.1)
    const sc = Math.round(Fruit.getAverageScore(fr.data.rank) * fr.data.score * 0.1);
    const side = fr.x < R.stage.width * 0.5 ? 0 : 1;
    this.scoreTxt.setText(String(sc));
    const sw = this.scoreTxt.textWidth;
    const sx = side === 0 ? rx + rw : rx - sw;
    ctx.save();
    ctx.translate(Math.round(sx), Math.round(ry - 2));
    this.scoreTxt.draw(ctx);
    ctx.restore();

    // 3 barres de stats : vit (rose), cal (jaune), sta (bleu)
    const stats = [fr.data.vit, fr.data.cal, fr.data.sta];
    const cols = ['#ffcccc', '#ffffcc', '#ccccff'];
    const bx = side === 0 ? rx + rw : rx;
    const dir = side === 0 ? 1 : -1;
    ctx.save();
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = cols[i];
      ctx.lineWidth = 2;
      const yy = Math.round(ry - 2 + 11 + i * 3) + 0.5;
      ctx.beginPath();
      ctx.moveTo(bx + dir * 3, yy);
      ctx.lineTo(bx + dir * (3 + stats[i]), yy);
      ctx.stroke();
    }
    ctx.restore();
  }
  kill() { if (this.layer) this.layer.remove(); super.kill(); }
}

// Réinitialise les singletons/listes statiques entre parties (cf. resetFxStatics).
export function resetCardFxStatics() {
  Magnet.me = null;
  Flag.me = null;
  Smiley.list = [];
  BlackHole.ACTIVE = false;
}
