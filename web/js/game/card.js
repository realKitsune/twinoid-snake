// Port de Card.hx (+ GfxCard.hx) : sprite recto/verso, activation, actions au clavier.
// Les tables CARD_ON_ACTIVE / CARD_ON_DEACTIVE / CARD_ACTIONS reprennent les trois `switch`
// de Card.hx (onActive, onDeactive, registerAction). Les effets eux-mêmes vivent dans
// cardfx.js, un par classe fx/*.hx.
import { Element, DObj, mm } from './engine.js';
import { Gfx } from './gfx.js';
import { CARDS, CARD_INDEX } from '../data.js';
import { R } from './ctx.js';
import { FX } from './fx.js';
import { Bonus } from './bonus.js';
import * as CFX from './cardfx.js';
import { Fruit } from './fruit.js';

export const CARD_W = 43;
export const CARD_H = 62;
const FLIP_SPEED = 0.08;

// ===== actions au déclenchement manuel (touche) =====
const CARD_ACTIONS = {
  // --- coupes
  TRONCONNEUSE: () => { R.game.snake.cut(60 + R.game.seed.random(60), true, true); },
  SAW: () => {
    const g = R.game;
    g.snake.cut(70, true, true);
    if (g.have('BRAKE') && g.cards.length <= 3) new CFX.IncWidth(5);
    g.incSpeed(3);
  },
  BIG_SCISSOR: () => { const s = R.game.snake; s.cut(Math.trunc(s.length * 0.3), true, true); },
  SCISSOR: () => { const s = R.game.snake; s.cut(Math.trunc(s.length * 0.1), true, true); },
  BLENDER: () => { R.game.snake.cut(50, true, true); },
  SWORD: () => {
    const s = R.game.snake;
    s.cut(Math.trunc(s.length * 0.5), true, true);
    R.game.incFrutipower(-Math.trunc(R.game.frutipower * 0.5));
  },
  HAMMER: () => {
    const s = R.game.snake;
    s.cut(Math.trunc(s.length * 0.75), true, true);
    new CFX.IncWidth(-50);
  },

  // --- déplacement / vitesse
  BOOTS: () => { R.game.incSpeed(-Math.trunc(R.game.speed)); },
  PIPE: () => {
    R.game.snake.reverse();
    if (R.game.have('POTION_YELLOW')) for (let i = 0; i < 3; i++) R.game.specialSpawn('Yellow');
  },
  WATCH: (c) => { if (R.game.gtimer < 100) return false; new CFX.Watch(); },

  // --- invocations de bonus
  PIRATE: (c) => {
    const b = Bonus.spawn('BONUS_CHEST'); b.launch(0, 0, -4); new FX.Flash(b.sprite);
    if (R.game.have('PIRATE')) c._cdown = c.data.time - 200;
  },
  DOLPHIN: () => { const b = Bonus.spawn('BONUS_RING'); b.launch(0, 0, -4); new FX.Flash(b.sprite); },
  SMALL_CHEST: () => {
    const max = 3 + R.game.numCard('PIRATE');
    const list = ['BONUS_AMULET_BLUE', 'BONUS_AMULET_GREEN', 'BONUS_AMULET_RED'];
    for (let i = 0; i < max; i++) {
      const b = Bonus.spawn(list[i % 3]);
      b.launch(0, 0, -4);
      new FX.Flash(b.sprite);
    }
  },
  SQUIRREL: () => { Bonus.spawnRandom(); },
  MAGIC_HAT: () => { new CFX.MagicHat(); },

  // --- fruits
  FRUCTWINER: () => {
    // duplique chaque fruit présent, les deux copies partent en sens opposés
    const g = R.game;
    const a = g.fruits.slice();
    if (a.length >= 100) return;
    for (const fr of a) {
      const nfr = Fruit.get(fr.data.rank);
      nfr.x = fr.x; nfr.y = fr.y; nfr.timer = fr.timer;
      const an = g.seed.rand() * 6.28;
      [fr, nfr].forEach((cfr, i) => cfr.launch(an + i * 3.14, 3, -3));
      nfr.etheral = true;
    }
  },
  THORNS: () => { R.game.specialSpawn('Flower'); },
  HONEYPOT: () => {
    const sn = R.game.snake;
    new CFX.ExploSpawnFruit(sn.x, sn.y, 'Sugar', 10);
  },
  KAZOO: () => {
    const sn = R.game.snake;
    new CFX.FruitPath(sn.x, sn.y, sn.angle, R.game.getRandomFruitRank(),
      7 - R.game.numCard('AMPLI') * 2);
  },
  POTION_GREEN: () => { for (const o of R.game.snake.stomach) o.sens = -1; },
  TENNIS_BALL: () => {
    const max = 1 + R.game.numCard('LADLE');
    for (let i = 0; i < max; i++) new CFX.TennisBall(i);
  },

  // --- effets à part entière
  TONGUE: () => { new CFX.Tongue(); },
  SOUP: (c) => { new CFX.Soup(); if (R.game.have('BUCKET')) c._cdown = Math.floor(c.data.time / 2); },
  HORN: (c) => { new CFX.Horn(); if (R.game.have('POTION_ORANGE')) c._cdown = c.data.time - 200; },
  BLACK_HOLE: (c) => { new CFX.BlackHole(); if (R.game.have('GALAXY')) c._cdown = Math.floor(c.data.time / 2); },
  BOMB: () => { new CFX.Bomb(); },
  POISON: () => { new CFX.Poison(); },
  SPONGE: () => { new CFX.Sponge(); },
  DIJONCTOURS: () => { new CFX.Dijonctours(); },
  GALAXY: () => { new CFX.Retro(); },
  EXIT: () => { new CFX.Exit(0.3); },
  SOAP: () => { new FX.Soap(); },
  CHAUSSON: () => { new FX.Chausson(); },
  WOT_WISP: () => { new FX.Wotp(); },
  LOCK: () => { R.game.toggleFrutiLock?.(); },
  FLAG: (c) => { if (CFX.Flag.me && !c._flagBet) CFX.Flag.me.doBet(); return false; },
};

// ===== effets passifs à l'activation/désactivation (onActive/onDeactive) =====
const CARD_ON_ACTIVE = {
  ARROSOIR: () => R.game.incFrutipower(10),
  BARROW: () => R.game.incFrutipower(25),
  CONCRETE_MIXER: (c) => { R.game.incFrutipower(50); new CFX.AutoIncFrutipower(c, -0.1); },
  PICK_AXE: () => { new CFX.IncWidth(50); },
  DETONATOR: () => Bonus.incWeight('BONUS_DYNAMITE', 60),
  ECSTASY: () => Bonus.incWeight('BONUS_PILLULE', 100),
  HAMBURGER: () => R.game.snake.incLength(100),
  AMPLI: () => {
    Bonus.incWeight('BONUS_FLUTE', 16);
    Bonus.incWeight('BONUS_GUITAR', 8);
    Bonus.incWeight('BONUS_TRUMPET', 4);
  },
  GALAXY: (c) => { new CFX.Fluid(c); },
  MAGNET: (c) => { new CFX.Magnet(c); },
  STEROID: (c) => { new CFX.Steroid(c); },
  GLOBE: (c) => { new CFX.Globe(c); },
  FERTILIZER: (c) => { new CFX.Fertilizer(c); },
  PARANOIA: (c) => { new CFX.Closer(c); },
  CRYSTAL_BALL: (c) => { new CFX.Seer(c); },
  POTION_PINK: (c) => { new CFX.FruitJump(c); },
  HORMONES: (c) => { new CFX.AutoIncQueue(c); },
  FOG: (c) => { new CFX.Fog(c); },
  DISCO: (c) => { new CFX.Disco(c); },
  GHOST: (c) => { new CFX.Chrono(c, 120, () => { new CFX.Ghost(); }); },
  BATTERY: (c) => { new FX.Battery(c); },
  VIRUS: (c) => { new FX.Virus(c); },
  BLENDER: (c) => { new CFX.Blender(c); },   // fusion passive (la coupe est une action)
  TRAINING: () => { new CFX.Training(); },
  BOUNTY: (c) => { if (!R.game.have('PICK_AXE')) new CFX.Bounty(c); },
  BROOM: (c) => { new CFX.Broom(c); },
  FUNNEL: (c) => { new CFX.Funnel(c); },
  PIN: (c) => { new CFX.Pin(c); },
  PINK_RIBBON: (c) => { new CFX.PinkRibbon(c); },
  SMILEY: (c) => { new CFX.Smiley(c); },
  FLAG: (c) => { new CFX.Flag(c); },
  ROLLER: () => {},   // effet réel = double poussée (test passif dans Snake.move)
  REGLISSE: (c) => { new CFX.BlackSnake(c); },
  SCANNER: (c) => { new CFX.Scanner(c); },
  RUNE_VITAMIN: (c) => { new CFX.Rune(c, 0); },
  RUNE_SLIM: (c) => { new CFX.Rune(c, 1); },
  RUNE_STRENGTH: (c) => { new CFX.Rune(c, 2); },
  RUNE_BOOST: (c) => { new CFX.Rune(c, 3); },
};
const CARD_ON_DEACTIVE = {
  ARROSOIR: () => R.game.incFrutipower(-10),
  BARROW: () => R.game.incFrutipower(-25),
  CONCRETE_MIXER: () => R.game.incFrutipower(50),
  PICK_AXE: () => { new CFX.IncWidth(-50); },
  DETONATOR: () => Bonus.incWeight('BONUS_DYNAMITE', -60),
  ECSTASY: () => Bonus.incWeight('BONUS_PILLULE', -100),
  HAMBURGER: () => R.game.snake.incLength(-100),
  AMPLI: () => {
    Bonus.incWeight('BONUS_FLUTE', -16);
    Bonus.incWeight('BONUS_GUITAR', -8);
    Bonus.incWeight('BONUS_TRUMPET', -4);
  },
};

export class Card {
  constructor(typeId) {
    this.type = typeId;
    this.idx = CARD_INDEX[typeId];
    this.data = CARDS[this.idx];
    this.sprite = new Element();
    this.sprite.setAlign(0.5, 0.5);
    this.mojo = this.data.mojo;

    this.coef = 0;
    this.active = false;
    this.cooldown = 0;
    this.cooldownMax = 0;
    this.id = 0;

    this.genSprite();
  }

  genSprite() {
    this.face = new DObj();
    this.back = new DObj();

    this.illus = new Element();
    this.illus.setAlign(0.5, 0.5);
    this.illus.drawFrame(Gfx.arts.get(this.idx));
    this.face.addChild(this.illus);

    const cover = new Element();
    cover.setAlign(0.5, 0.5);
    cover.drawFrame(Gfx.main.get(1, 'cards'));
    this.face.addChild(cover);

    const backCover = new Element();
    backCover.setAlign(0.5, 0.5);
    backCover.drawFrame(Gfx.main.get(0, 'cards'));
    this.back.addChild(backCover);

    this.shade = new Element();
    this.shade.setAlign(0.5, 0.5);
    this.shade.y = 1;
    this.shade.drawFrame(Gfx.main.get(0, 'cards'));
    this.shade.setPercentColor(1, 0x308015);

    this.sprite.addChild(this.shade);
    this.sprite.addChild(this.face);
    this.sprite.addChild(this.back);
    this.majSprite();
  }

  majSprite() {
    const c = this.coef;
    // rotation "flip" verticale simulée par un scaleX signé
    const sx = Math.sin(c * Math.PI);
    this.face.scaleX = c < 0.5 ? 1 - c * 2 : -(c - 0.5) * 2;
    this.back.scaleX = c < 0.5 ? -(0.5 - c) * 2 : (c - 0.5) * 2;
    this.face.visible = c < 0.5;
    this.back.visible = c >= 0.5;
    this.shade.scaleX = 1 - sx * 0.5;
    this.shade.alpha = 1 - sx * 0.75;
  }

  flipIn() { if (!this.active) this.flip(); }
  flipOut() { if (this.active) this.flip(); }
  flip() {
    this.active = !this.active;
    if (this.active) this.onActive(); else this.onDeactive();
    this._flipping = true;
  }
  update() {
    if (this._flipping) {
      const sens = this.active ? -1 : 1;
      this.coef = mm(0, this.coef + sens * FLIP_SPEED, 1);
      this.majSprite();
      if (this.coef === 0 || this.coef === 1) this._flipping = false;
    }
    if (this.cooldown > 0) {
      this.cooldown--;
      this.majDark();
    }
  }
  majDark() {
    // assombrit la carte pendant le cooldown (approximation : alpha du shade)
    this.shade.alpha = this.cooldown > 0 ? 0.4 + 0.4 * (this.cooldown / (this.cooldownMax || 1)) : 1 - Math.sin(this.coef * Math.PI) * 0.75;
  }

  onActive() {
    const fn = CARD_ON_ACTIVE[this.type];
    if (fn) fn(this);
    R.game.incFrutipower(0);
    Card.checkHand();
  }
  onDeactive() {
    const fn = CARD_ON_DEACTIVE[this.type];
    if (fn) fn(this);
    Card.checkHand();
  }

  // Card.checkHand : recalcule les états dépendant de la MAIN entière.
  // Combo « toutes les potions » : queue arc-en-ciel + fruits doublés.
  static checkHand() {
    const g = R.game, sn = g && g.snake;
    if (!sn) return;
    sn.rainbow = g.haveMany(['POTION_RED', 'POTION_ORANGE', 'POTION_YELLOW',
      'POTION_GREEN', 'POTION_BLUE', 'POTION_PINK']);
  }

  action() {
    if (!this.active || this.cooldown > 0) return;
    const fn = CARD_ACTIONS[this.type];
    // carte à effet permanent (Plume, Disco, Grotte…) : pas d'action au clavier, comme
    // dans Card.registerAction qui n'enregistrait rien pour elles
    if (!fn) return;
    this._cdown = null;                      // une action peut le fixer pour cette fois
    if (fn(this) === false) return;          // action refusée : pas de cooldown
    this.fxUse();
    const cdown = this._cdown != null ? this._cdown : this.data.time;
    if (cdown === -1) this.flip();
    else if (cdown != null && cdown > 0) this.setCooldown(cdown);
  }
  setCooldown(n) {
    this.cooldownMax = n;
    this.cooldown = n;
  }

  onDeath() {
    if (!this.active) return;
    if (this.type === 'CHEESE') this.cash(5000);
    if (this.type === 'SOCKS') this.cash(Math.ceil(R.game.score * 0.15));
    if (this.type === 'CHRONO') {
      if (R.game.getTime() < 3 * 60000) this.cash(R.game.score);
      else this.flipOut();
    }
  }
  cash(score, out = true) {
    this.fxUse();
    if (out) this.flipOut();
    R.game.incScore(score, this.sprite.x, this.sprite.y);
  }

  getDesc() { return this.data.desc || ''; }
  fxUse() { new FX.Flash(this.sprite, 0.1); }
  fxOver() { this.sprite.filters = [{ type: 'glow', blur: 2, strength: 10, color: 0xAAFF00 }]; }
  fxOut() { this.sprite.filters = []; }
  displayCopies(n) { /* affiché via composant HTML plutôt que sprite ici */ }
}
