// Port simplifié des effets fx/*.hx : on garde les effets visuels/gameplay les plus
// visibles (flash, étincelles, score volant, mort de fruit, protection bouclier...) et on
// fournit des groupes légers (Virus/Soap/Chausson/Battery/Brake/MagicPowder/Wotp) utilisés
// comme "état actif" par Card/Snake/Fruit, avec une API compatible (me, ACTIVE, coef...).
import { mm, scos, ssin, DObj, Element, BitmapText } from './engine.js';
import { Gfx } from './gfx.js';
import { Part } from './part.js';
import { Stage } from './stage.js';
import { R } from './ctx.js';

class Fx {
  constructor() {
    R.game.effects.push(this);
  }
  update() {}
  kill() {
    const a = R.game.effects;
    const i = a.indexOf(this);
    if (i >= 0) a.splice(i, 1);
  }
  get sn() { return R.game.snake; }
}

// ===== AssBlood (fx/AssBlood.hx) =====
// Traînée de sang laissée par le moignon : un pinceau animé (blood_trace) est
// tamponné à chaque image sur le calque de sang, à la pointe de la queue et
// orienté selon sa direction. L'effet meurt quand l'animation est finie.
class AssBloodFx extends Fx {
  constructor(speed = 0.2) {
    super();
    const def = Gfx.fx.getAnim('blood_trace');
    this.def = def;
    // durée totale de l'anim en ticks (times clampé au nb de frames, convention du port)
    let total = 0;
    for (let i = 0; i < def.frames.length; i++) total += def.times[Math.min(i, def.times.length - 1)];
    this.total = total;
    this.speed = speed;   // 12/n dans Snake.cut : grosse coupe -> lent -> longue traînée
    this.t = 0;           // avancement dans l'anim, en ticks
  }
  // indice de frame courant -> vrai objet Frame (comme Anim.currentFrame)
  _frameAt(t) {
    const def = this.def;
    let acc = 0;
    for (let i = 0; i < def.frames.length; i++) {
      acc += def.times[Math.min(i, def.times.length - 1)];
      if (t < acc) return def.store.frames[def.base + def.frames[i]];
    }
    return def.store.frames[def.base + def.frames[def.frames.length - 1]];
  }
  update() {
    const sn = R.game.snake;
    const st = R.stage;
    if (!sn || !st) { this.kill(); return; }
    const a = sn.queue;
    if (a.length >= 2) {
      // pointe de la queue (moignon) : on tamponne le pinceau à chaque image,
      // orienté selon la queue ; la queue se déplace -> traînée continue.
      const p = a[a.length - 1];
      const p2 = a[a.length - 2];
      const ang = Math.atan2(p2.y - p.y, p2.x - p.x);
      const fr = this._frameAt(this.t);
      if (fr) st.drawGoreFrameRot(fr, p.x, p.y, ang);
    }
    this.t += this.speed;
    if (this.t >= this.total) this.kill();
  }
}

// ===== QueueDeath (fx/QueueDeath.hx) =====
// Le tronçon sectionné ne disparaît pas d'un coup : il reste dessiné et se rétracte
// (size 1 -> 0) en une quinzaine d'images. `setBurn()` le fait virer au rouge/noir
// avec des flammèches, pour les cartes qui brûlent la queue.
class QueueDeathFx extends Fx {
  constructor(from, to) {
    super();
    this.coef = 0;
    this.burning = false;
    this.mcq = new DObj();
    R.stage.dm.add(this.mcq, Stage.DP_SNAKE);
    const a = R.game.snake ? R.game.snake.queue : [];
    this.queue = a.filter(p => p.pos >= from && p.pos <= to).map(p => ({ ...p }));
    if (this.queue.length === 0) this.kill();
  }
  setBurn() { this.burning = true; }
  update() {
    this.coef = Math.min(this.coef + 0.07, 1);
    this.mcq.gfx.clear();
    SnakeRef.drawQueue(this.queue, this.mcq.gfx, 1 - this.coef);
    if (this.burning) {
      const lim = 0.2;
      let col;
      if (this.coef < lim) {
        const c = 1 - this.coef / lim;
        col = (255 << 16) | (Math.floor(c * 255) << 8);
      } else {
        const c = Math.max(1 - ((this.coef - lim) / (1 - lim)) * 2, 0);
        col = Math.floor(255 * c) << 16;
      }
      this.mcq.setPercentColor(1, col);
      const max = Math.max(1, Math.floor(this.queue.length / 4));
      const ec = 4 + (1 - this.coef) * 14;
      for (let i = 0; i < max; i++) {
        const ring = this.queue[Math.floor(Math.random() * this.queue.length)];
        const p = Part.get();
        p.sprite.setAnim(Gfx.fx.getAnim('miniflame'), false);
        p.sprite.anim.onFinish = () => p.kill();
        p.x = ring.x + (Math.random() - 0.5) * ec;
        p.y = ring.y + (Math.random() - 0.5) * ec;
        p.weight = -0.1;
        R.stage.dm.add(p.sprite, Stage.DP_FX);
      }
    }
    if (this.coef === 1) this.kill();
  }
  kill() {
    this.mcq.remove();
    super.kill();
  }
}

// ===== Flash : clignotement de teinte sur un DObj =====
class FlashFx extends Fx {
  constructor(mc, sp = 0.1, type = 0, color = null) {
    super();
    this.root = mc;
    this.speed = sp;
    this.type = type;
    this.color = color;
    this.coef = 1;
    this.maj();
  }
  update() {
    if (!this.root.visible) return;
    this.coef = Math.max(this.coef - this.speed, 0);
    this.maj();
    if (this.coef === 0) this.kill();
  }
  maj() {
    if (this.color == null) this.root.setColor(0, Math.floor(255 * this.coef));
    else this.root.setPercentColor(this.coef, this.color);
  }
  glow(str, bl) {
    this.root.filters = this.coef > 0 ? [{ type: 'glow', blur: bl, strength: str, color: this.color ?? 0xFFFFFF }] : [];
  }
}

// ===== Sparkling : étincelles autour d'un point =====
class SparklingFx extends Fx {
  constructor(mc, time = 10, freq = 1) {
    super();
    this.root = mc;
    this.timer = time;
    this.freq = freq;
    this.ray = 10;
    this.anim = 'spark_onde';
  }
  update() {
    if (!this.root.visible) return;
    if (this.timer % this.freq === 0) {
      const p = R.stage.getPart(this.anim);
      p.x = (this.root.x ?? 0) + (Math.random() * 2 - 1) * this.ray;
      p.y = (this.root.y ?? 0) + (Math.random() * 2 - 1) * this.ray;
      p.weight = -(0.1 + Math.random() * 0.2);
      p.sprite.blendMode = 'add';
    }
    if (this.timer-- === 0) this.kill();
  }
}

// ===== Score volant =====
// ===== fx/Score.hx : le gain (ou la perte) s'affiche sur le fruit mangé =====
// fontA pour un gain, fontB pour une perte — deux rangées de la même planche
// (chiffres 10x14 + le signe « - » en 11e glyphe). Ondulation à l'apparition,
// puis écrasement au bout de 40 images.
class ScoreFx extends Fx {
  constructor(x, y, score) {
    super();
    const font = score < 0 ? Gfx.fontB : Gfx.fontA;
    this.txt = new BitmapText(font);
    this.txt.x = x;
    this.txt.y = y;
    this.txt.align = 0.5;
    this.txt.ec = -2;
    this.txt.setText(String(score));
    this.txt.setWave(6, 0, 60, 80, 0.9);
    R.stage.dm.add(this.txt, Stage.DP_FX);
    this.timer = 40;
  }
  update() {
    if (--this.timer === 0) this.txt.squeeze(-0.15);
    this.txt.update();
    if (this.timer < 0 && this.txt.coef === 0) this.kill();
  }
  kill() { this.txt.remove(); super.kill(); }
}

// ===== Fruit mangé : vole vers le serpent =====
// fx/Eaten.hx : le fruit avalé file vers la bouche en rétrécissant, posé en DP_BG donc
// sous le serpent. `eater` = le serpent noir (Réglisse) quand c'est lui qui l'attrape,
// sinon le serpent du joueur. Sans cette animation le fruit disparaissait sur place, ce
// qui donnait l'impression que le mangeur happait les fruits à distance.
// (Le champ `spc` de l'original est calculé mais jamais lu : non porté.)
class EatenFx extends Fx {
  constructor(fr, eater = null) {
    super();
    this.eater = eater;
    this.coef = 0;
    this.el = new Element();
    this.el.drawFrame(Gfx.fruits.get(fr.gid));
    this.el.x = fr.x; this.el.y = fr.y;
    R.stage.dm.add(this.el, Stage.DP_BG);
  }
  update() {
    this.coef = Math.min(this.coef + 0.1, 1);
    const t = this.eater || this.sn;
    if (!t) { this.kill(); return; }
    this.el.x += (t.x - this.el.x) * this.coef;
    this.el.y += (t.y - this.el.y) * this.coef;
    this.el.scaleX = this.el.scaleY = 1 - this.coef;
    if (this.coef === 1) this.kill();
  }
  kill() { if (this.el) { this.el.remove(); this.el = null; } super.kill(); }
}

// ===== Marqueurs d'état "actif" partagés (Soap/Battery/Chausson/Brake/Virus...) =====
class Chausson { static ACTIVE = false; static coef = 1; }
// fx/Battery.hx (Pile) : le serpent ralentit près des bords (coef 0.1 au mur -> 1 au centre)
class Battery extends Fx {
  static ACTIVE = false; static coef = 1; static LIMIT = 30;
  constructor(card) {
    super();
    this.card = card;
    if (Battery.ACTIVE) { this.dup = true; return; }
    Battery.ACTIVE = true; Battery.coef = 1;
  }
  update() {
    if (this.dup) { this.kill(); return; }
    if (this.card && !this.card.active) { this.kill(); return; }
    const sn = this.sn, st = R.stage; if (!sn || !st) return;
    const dif = Math.min(sn.x, sn.y, st.width - sn.x, st.height - sn.y);
    Battery.coef = 0.1 + Math.min(1, dif / Battery.LIMIT) * 0.9;
  }
  kill() { if (!this.dup) { Battery.ACTIVE = false; Battery.coef = 1; } super.kill(); }
}
// fx/Brake.hx (Freins) : à chaque bonus ramassé, ralentit (coef ~0.5) puis revient à 1
class Brake extends Fx {
  static ACTIVE = false; static coef = 1; static timer = 0;
  constructor() {
    super();
    Brake.timer = 200;                       // chaque bonus relance le ralentissement
    if (Brake.ACTIVE) { this.dup = true; return; }
    Brake.coef = 1; Brake.ACTIVE = true;
  }
  update() {
    if (this.dup) { this.kill(); return; }
    const ta = (Brake.timer-- < 0) ? 1 : 0.5;
    Brake.coef += (ta - Brake.coef) * 0.1;
    if (Brake.coef > 0.99) this.kill();
  }
  kill() { if (!this.dup) Brake.ACTIVE = false; super.kill(); }
}
// fx/Soap.hx (Savonet) : glissade — vitesse jusqu'à x3 (1+sin*2) sur ~10 images + savon
class Soap extends Fx {
  static ACTIVE = false; static speedCoef = 1;
  constructor() {
    super();
    if (Soap.ACTIVE) { this.dup = true; return; }
    Soap.ACTIVE = true; Soap.speedCoef = 1; this.coef = 0;
  }
  update() {
    if (this.dup) { this.kill(); return; }
    const sn = this.sn;
    this.coef = Math.min(this.coef + 0.1, 1);
    Soap.speedCoef = 1 + ssin(this.coef * Math.PI) * 2;
    if (sn) {
      const p = R.stage.getPart('soap', Stage.DP_UNDER_FX);
      p.x = sn.x + (Math.random() * 2 - 1) * 4;
      p.y = sn.y + (Math.random() * 2 - 1) * 4;
      if (p.randMirror) p.randMirror();
      p.updatePos();
    }
    if (this.coef === 1 || (sn && sn.dead)) this.kill();
  }
  kill() { if (!this.dup) Soap.ACTIVE = false; super.kill(); }
}
class Virus { static me = null; onFruitVanish() {} isOk() { return true; } }
class Wotp { static GRAVEYARD = []; }
class MagicPowder { static MAX = 0; }

// ===== Effets carte-liés génériques (remplacent les classes fx.* dédiées) =====
class CardFx extends Fx {
  constructor(card) { super(); this.card = card; }
}
// fx/DragFruit.hx (Ventouse) : chaque fruit dérive vers le fruit LE PLUS PROCHE (les fruits
// s'agglutinent — ils ne foncent PAS vers le serpent), à une vitesse qui décroît par friction
// et s'éteint dès qu'elle passe sous 0.5. Effet doux et bref, pas une aspiration continue.
class DragFruit extends Fx {
  constructor(fr, pow) {
    super();
    this.fruit = fr;
    this.fid = fr.initId;                         // détecte le recyclage du fruit (pool)
    this.speed = 3 + pow * 0.5;
    this.frict = pow === 1 ? 0.91 : pow === 2 ? 0.95 : pow === 3 ? 0.97 : 0.98;
  }
  update() {
    const g = R.game;
    if (this.fruit.death || this.fruit.initId !== this.fid) { this.kill(); return; }
    let trg = null, dist = 9999;
    for (const fr of g.fruits) {
      if (fr === this.fruit) continue;
      const dx = fr.x - this.fruit.x, dy = fr.y - this.fruit.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < dist) { trg = fr; dist = d; }
    }
    if (trg) {
      if (dist > 18) {
        const a = Math.atan2(trg.y - this.fruit.y, trg.x - this.fruit.x);
        this.fruit.x += scos(a) * this.speed;
        this.fruit.y += ssin(a) * this.speed;
        this.fruit.updatePos();
        if (g.gtimer % 3 === 0) this.fruit.fxShade(Gfx.col('green_0'), 'lighter');
      }
      this.speed *= this.frict;
    }
    if (this.speed < 0.5) this.kill();
  }
}

export const FX = {
  Flash: FlashFx,
  Sparkling: SparklingFx,
  Score: ScoreFx,
  Eaten: EatenFx,
  Chausson, Battery, Brake, Soap, Virus, Wotp, MagicPowder,
  CardFx, DragFruit,
  AssBlood: AssBloodFx,
  QueueDeath: QueueDeathFx,
};

// Réinitialise les états statiques partagés entre parties (une nouvelle Game dans le
// même onglet — ex. rejouer depuis le débriefing — ne doit pas hériter des flags de la
// partie précédente). Appelé au constructeur de Game.
export function resetFxStatics() {
  Chausson.ACTIVE = false; Chausson.coef = 1;
  Battery.ACTIVE = false; Battery.coef = 1;
  Brake.ACTIVE = false; Brake.coef = 1; Brake.timer = 0;
  Soap.ACTIVE = false; Soap.speedCoef = 1;
  Virus.me = null;
  Wotp.GRAVEYARD = [];
  MagicPowder.MAX = 0;
}

// Snake importe fx.js : on récupère la classe après coup pour éviter le cycle
// d'imports (fx -> snake -> fx). Game l'injecte au démarrage.
export let SnakeRef = null;
export function setSnakeRef(c) { SnakeRef = c; }

export function fxFlash(mc, sp, type, color) { return new FlashFx(mc, sp, type, color); }
