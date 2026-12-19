// Port de Game.hx : orchestration d'une partie (arène, cartes, boucle de mise à jour,
// spawn des fruits/bonus, score, frutibarre, fin de partie + envoi au serveur)
import { DObj, DepthManager, Screen, Rand, mm, cssCol } from './engine.js';
import { Gfx } from './gfx.js';
import { FruitFaller } from './fruitfaller.js';
import { Debriefing } from './debriefing.js';
import { Stage } from './stage.js';
import { Snake } from './snake.js';
import { Fruit } from './fruit.js';
import { Bonus } from './bonus.js';
import { Card } from './card.js';
import { Inter } from './inter.js';
import { LoadingBox, ControlPanel, PausePanel } from './panel.js';
import { setSnakeRef, FX, resetFxStatics } from './fx.js';
import { resetCardFxStatics } from './cardfx.js';
import * as PFX from './passivefx.js';

// fx/QueueDeath a besoin de Snake.drawQueue, mais snake.js importe déjà fx.js :
// on injecte la référence ici pour ne pas créer de cycle d'imports.
setSnakeRef(Snake);
import { Part } from './part.js';
import { FRUITS, FRUIT_BY_RANK } from '../data.js';
import { R } from './ctx.js';
import { api } from '../site.js';

export const MARGIN = 56;
const TOP = 12;
const BOTTOM = 4;
const MCW = 400, MCH = 210;

const FRUIT_TIMER = 360;
const FRUTIPOWER_MAX = 100;
const FRUTIPOWER_PENALTY = 200;
const FREQ_FRUIT = 90;
const SNAKE_AUTO_ACC = 0.3;

export class Game {
  constructor(canvas, hudLayer, { id, seed, cards, onEnd, onExit, fonts, intro, replay, replayInfo }) {
    // repart d'un état propre : les flags/singletons statiques des effets ne doivent pas
    // fuir d'une partie à l'autre (rejouer depuis le débriefing sans recharger la page).
    resetFxStatics();
    resetCardFxStatics();
    R.game = this;
    this.canvas = canvas;
    this.hudLayer = hudLayer;
    // ===== mode replay (GM_REPLAY) : on rejoue le flux d'entrées enregistré au lieu de
    // lire souris/clavier. Le seed rend toute l'aléa déterministe -> déroulé identique.
    this.replayMode = !!replay;
    this.replayData = replay ? Array.from(replay) : null;
    this.replayIndex = 0;
    this.replayInfo = replayInfo || null;
    this.id = id;
    this.onEnd = onEnd;
    this.onExit = onExit;
    this.fonts = fonts;

    this.training = cards.some(t => t === 'TRAINING');
    this.root = new DObj();
    this.dm = new DepthManager(this.root);

    this.seed = new Rand(seed);
    this.seedNum = seed;

    this.gtimer = 0;
    this.rgtimer = 0;
    this.mtimer = 0;
    this.dynamiteCount = 0;

    this.gameLog = { fruits: [], bonus: [], frutipowerMax: 0, lengthMax: 0, chrono: 0, score: 0 };
    this.parts = [];
    this.fruits = [];
    this.bonus = [];
    this.obstacles = [];
    this.effects = [];
    this.nextPos = [];

    this.score = 0;
    this.frutipower = 0;
    this.frutipowerMax = FRUTIPOWER_MAX;
    this.frutiRangePenalty = FRUTIPOWER_PENALTY;
    this.freqFruit = FREQ_FRUIT;

    this.speed = 0;
    this.accTimer = 0;
    this.shield = 0;
    this.shieldCoef = 0;
    this.shieldMax = 3;
    this.frutiLock = false;
    this.goreSpots = true;
    // sang activé/désactivé (persisté comme so.data.gore) : recolore bmpFx et bloodColor
    this.gore = null;
    let goreSaved = true;
    try { goreSaved = localStorage.getItem('snake_gore') !== '0'; } catch (e) { /* pas de storage */ }
    this.setGore(goreSaved);
    // drapeaux posés par les effets de cartes (cardfx.js)
    this.retro = false;      // GALAXY : commandes inversées
    this.seer = false;       // CRYSTAL_BALL : valeur des fruits révélée
    this.wrap = false;       // GLOBE : bords traversants
    this.fruitMax = 8;       // FERTILIZER : nombre de fruits simultanés
    this.screenFlash = 0;    // voile blanc (fx/Ankh)

    Fruit.initStats();
    Bonus.cloneData();

    this.hand = cards;
    this.cards = [];
    for (const t of cards) {
      const c = new Card(t);
      c.id = this.cards.length;
      this.cards.push(c);
    }

    this.stage = new Stage(MCW - MARGIN * 2, MCH - (TOP + BOTTOM));
    this.stage.setPos(MARGIN, TOP);

    this.inter = new Inter();
    this.record = [];
    this.recordIndex = 0;
    this.cardEvent = [];
    this.click = false;

    this.controlType = 'mouse';
    this.snake = new Snake();

    this.screen = new Screen(canvas, this.root, 2);
    this._bindControls();
    this._layoutCardsDom();

    if (intro) {
      // séquence d'intro fidèle (Game : panel de contrôle -> plateau qui monte + HUD qui
      // descend -> cartes retournées -> serpent). Le plateau part sous l'écran, le HUD
      // au-dessus, le serpent masqué ; les cartes restent face cachée (non activées).
      this.stage.root.y = TOP + 400;
      this.inter.root.y = -100;
      this.snake.root.visible = false;
      // Game : on ne redemande plus le mode après l'avoir choisi 8 fois d'affilée
      const pref = this._readControlPref();
      if (pref && pref.repeat >= 8) {
        this.controlType = pref.type;
        this._startBoardIntro();
      } else {
        this.panel = new ControlPanel(this.fonts, () => this._startBoardIntro());
        this.action = 'panel';
      }
    } else {
      this.inter.root.y = 0;
      for (const c of this.cards) c.flipIn();
      for (const c of this.cards) { c.coef = 1; c.majSprite(); }
      this.action = 'play';
      this.snake.dead = false;
      this.playTime = Date.now();
    }

    this._raf = null;
    this._tick = this._tick.bind(this);
    this._lastT = performance.now();
    this._acc = 0;
    this._raf = requestAnimationFrame(this._tick);
  }

  // ===== boucle =====
  _tick(t) {
    this._raf = requestAnimationFrame(this._tick);
    let dt = t - this._lastT;
    this._lastT = t;
    if (dt > 200) dt = 200;
    this._acc += dt;
    let steps = 0;
    while (this._acc >= 25 && steps < 8) { this.update(); this._acc -= 25; steps++; }
    if (this.action === 'debriefing') this.renderDebriefing();
    else if (this.screen) {
      this.screen.update();
      if (this.screenFlash > 0) {
        const ctx = this.screen.ctx;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = `rgba(255,255,255,${mm(0, this.screenFlash, 1)})`;
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      }
      // fondu de fin : voile green_1 croissant qui fait le lien avec le fond du débriefing
      if (this.action === 'exit' && this.exitFade > 0) {
        const ctx = this.screen.ctx;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        const g = Gfx.col('green_1');
        ctx.fillStyle = `rgba(${(g >> 16) & 255},${(g >> 8) & 255},${g & 255},${mm(0, this.exitFade, 1)})`;
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      }
      // fenêtre de choix du mode de déplacement, par-dessus la scène (repère natif x2)
      if (this.action === 'panel' && this.panel) {
        const ctx = this.screen.ctx;
        ctx.setTransform(2, 0, 0, 2, 0, 0);
        ctx.imageSmoothingEnabled = false;
        this.panel.render(ctx);
      }
      // panneau de pause, même repère
      if (this.pausePanel) {
        const ctx = this.screen.ctx;
        ctx.setTransform(2, 0, 0, 2, 0, 0);
        ctx.imageSmoothingEnabled = false;
        this.pausePanel.render(ctx);
      }
    }
  }
  destroy() {
    if (this._raf) cancelAnimationFrame(this._raf);
    this._unbindControls();
    if (this._onDebriefClick) {
      this.canvas.removeEventListener('click', this._onDebriefClick);
      this.canvas.removeEventListener('mousemove', this._onDebriefMove);
    }
    if (this._cardsDom) this._cardsDom.forEach(el => el.remove());
  }

  update() {
    this.mtimer++;
    // En pause, RIEN n'avance : ni le serpent, ni les fruits, ni l'enregistrement
    // des commandes — c'est ce que fait l'original (Game.update sort dès que le
    // panneau de pause existe). Ne tester la pause que dans control() laissait la
    // partie continuer sans rien inscrire dans le record : chaque image passée en
    // pause décalait le rejeu d'un cran, définitivement.
    if (this.pause) {
      if (this.pausePanel) {
        this.pausePanel.update();
        if (this.pausePanel.done) { this.pausePanel = null; this.pause = false; }
      } else this.pause = false;
      return;
    }
    if (this.action === 'debriefing') {
      for (const f of this.fallers) f.update(this.mtimer);
      this.debrief.update();
      return;
    }
    if (this.action === 'panel') { this.panel.update(); return; }
    if (this.action === 'intro') {
      this.updateIntro();
      for (const c of this.cards) c.update();   // synchronise le retournement DOM
      return;
    }
    if (this.action === 'play') this.updatePlay();
    else if (this.action === 'gameover') this.updateGameover();
    else if (this.action === 'exit') this.updateExit();

    const eff = this.effects.slice();
    for (const e of eff) e.update();
    for (const c of this.cards) c.update();
    const parts = this.parts.slice();
    for (const p of parts) p.update();

    if (this.shaker) this.updateShake();
  }

  updatePlay() {
    this.gtimer++;
    this.rgtimer++;
    this.control();
    this.snake.update();
    this.inter.updateChrono(this.getTime());
    this.inter.updateMouseIcon();       // grelots du curseur en mode souris
    this.inter.majFrutipower(this.frutipower / this.frutipowerMax);

    if (this.accTimer++ === 100) { this.accTimer = 0; this.incSpeed(SNAKE_AUTO_ACC); }

    while (this.nextPos.length < 5) this.nextPos.push(this.stage.getRandomPos(20, 40));

    let max = 0;
    for (const fr of this.fruits) if (!fr.has('Shit')) max++;
    if (this.have('ACE_SPADES')) max -= this.numBackCards();
    if (this.have('SMALL_BELLS') && max <= 1 + this.numCard('SQUIRREL')) max = 0;
    // GROTTO : « le nombre de fruits est toujours supérieur à la somme de vos boucliers ».
    // Même idiome que Grelots : mettre max à 0 force une apparition à chaque image tant
    // que le plancher n'est pas atteint. Plancher = shield + 1 (donc strictement au-dessus).
    if (this.have('GROTTO') && max <= this.shield) max = 0;
    if (max < 0) max = 0;
    const rnd = max * this.freqFruit;
    if (this.seed.random(rnd) === 0) this.spawnFruit();
    Bonus.trySpawn();

    if (this.gtimer % 10 === 0) this.incShield(0.015);
  }

  getTime() { return this.gtimer * 25; }

  getRandomFruitRank(c, k = 0) {
    if (c == null) c = this.seed.rand();
    if (this.have('TRAINING')) return 5;
    let frutiRangeMin = 0;
    if (this.have('PAILLASON')) frutiRangeMin = Math.floor((this.frutipower / this.frutipowerMax) * 60);
    const exp = 300 / (100 + this.frutipower * 2);
    const cc = Math.pow(c, exp);
    const max = (FRUITS.length - 1) - (1 - this.frutipower / this.frutipowerMax) * this.frutiRangePenalty;
    const range = max - frutiRangeMin;
    let rank = frutiRangeMin + Math.round(cc * range);
    rank = mm(0, rank, FRUITS.length - 1);
    const data = Fruit.getData(rank);
    if (data && this.seed.random(data.freq) > 0 && k < 20) return this.getRandomFruitRank(c, k + 1);
    if (this.have('IDOL') && this.seed.random(8) === 0) rank = Fruit.getNearest(rank, null);
    if (this.have('BOYCOTT') && rank === 0 && k < 20) return this.getRandomFruitRank(null, k + 1);
    if (this.have('GREEN_HOUSE') && this.have('VINE_LEAF')) rank = Fruit.getNearest(rank, 'Green');
    return rank;
  }
  spawnFruit() {
    let rank = this.getRandomFruitRank();
    let special = false;
    if (this.have('SURPRISE') && this.seed.random(5) === 0 && this.gtimer > 100) {
      const n = Math.floor(FRUITS.length * 0.4);
      rank = FRUITS.length - (12 + this.seed.random(n));
      if (this.have('DOLPHIN')) rank = 50 + this.seed.random(100);
      rank = mm(0, rank, FRUITS.length - 1);
      const c = this.getCard('SURPRISE');
      if (c) c.flip();
      special = true;
    }
    const fr = Fruit.get(rank);
    const p = this.nextPos.shift();
    fr.x = p.x; fr.y = p.y;
    fr.updatePos();
    if (special) fr.specialSpawn();
  }
  specialSpawn(type) {
    let rank = this.getRandomFruitRank();
    if (type != null) rank = Fruit.getNearest(rank, type);
    const fr = Fruit.get(rank);
    const p = this.stage.getRandomPos(20, 40);
    fr.x = p.x; fr.y = p.y;
    fr.updatePos();
    fr.specialSpawn();
  }

  // ===== score / frutipower =====
  incScore(inc, x, y) {
    this.score += inc;
    if (this.score < 0) this.score = 0;
    this.inter.majScore();
    // Game.incScore : le nombre s'affiche à l'endroit indiqué, sauf avec EGG_SHELL
    if (x != null && !this.have('EGG_SHELL')) new FX.Score(x, y, inc);
  }
  incFrutipower(inc) {
    if (this.frutiLock) return;
    const min = this.getFrutipowerMinimum();
    this.frutipower = mm(min, this.frutipower + inc, this.frutipowerMax);
    this.inter.majFrutipower(this.frutipower / this.frutipowerMax);
    this.gameLog.frutipowerMax = Math.max(this.frutipower, this.gameLog.frutipowerMax);
  }
  incSpeed(inc) { this.speed = mm(0, this.speed + inc, 10000); }
  incShield(inc) {
    if (this.shield === this.shieldMax) return;
    this.shieldCoef += inc;
    if (this.shieldCoef >= 1) { this.shieldCoef = 0; this.shield++; }
    this.inter.majShields();
  }
  protect() {
    if (this.shield <= 0) return false;
    this.shield--;
    this.inter.majShields();
    if (this.have('WRENCH', true)) this.incFrutipower(this.numCard('WRENCH'));
    if (this.have('MUSTARD') && this.have('EGG_SHELL', true)) this.specialSpawn('Nut');
    return true;
  }
  getFrutipowerMinimum() {
    let min = 0;
    if (this.have('CROISSANT')) min = 30;
    return min;
  }

  // ===== cartes =====
  have(cardType, show = false, readyOnly = false) {
    let ok = false;
    for (const c of this.cards) {
      if (c.type === cardType && c.active) {
        if (!readyOnly || c.cooldown === 0) { ok = true; if (show) c.fxUse(); }
      }
    }
    return ok;
  }
  haveMany(a) { return a.every(t => this.have(t)); }
  numCard(cardType) { return this.cards.filter(c => c.type === cardType && c.active).length; }
  getCard(cardType, checkCooldown = false) {
    return this.cards.find(c => c.type === cardType && c.active && (c.cooldown === 0 || !checkCooldown)) || null;
  }
  numBackCards() { return this.cards.filter(c => !c.active).length; }
  getHandId() { return this.cards.reduce((n, c) => n + c.idx, 0); }

  addObstacle(x, y, ray, f) { const o = { x, y, ray, collide: f }; this.obstacles.push(o); return o; }
  removeObstacle(o) { const i = this.obstacles.indexOf(o); if (i >= 0) this.obstacles.splice(i, 1); }

  // ===== contrôles =====
  _bindControls() {
    this._onKeyDown = (e) => {
      this._keys = this._keys || {};
      this._keys[e.code] = true;
      // évite le défilement de la page avec les flèches / espace pendant le jeu
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
      // e.key suit la disposition du clavier de l'utilisateur ; e.code désigne la touche
      // PHYSIQUE en repère QWERTY (sur un AZERTY, la touche marquée A émet code=KeyQ),
      // ce qui rendait A/Z/P inopérantes pour les claviers français.
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (e.code === 'Escape' || e.code === 'Enter' || key === 'p') this.togglePause();
      // touches d'action des cartes (AZERTY : A Z E R T Y)
      const keyMap = { a: 0, z: 1, e: 2, r: 3, t: 4, y: 5 };
      if (keyMap[key] != null) {
        const c = this.cards[keyMap[key]];
        // pas d'empilement pendant la pause : l'action partirait à la reprise
        if (c && this.cardEvent && this.gtimer >= 10 && !this.pause) this.cardEvent.push(c);
      }
    };
    this._onKeyUp = (e) => { if (this._keys) this._keys[e.code] = false; };
    this._onMouseMove = (e) => {
      const r = this.canvas.getBoundingClientRect();
      this._mouse = { x: (e.clientX - r.left) / 2, y: (e.clientY - r.top) / 2 };
      if (this.pausePanel) { this.pausePanel.move(this._mouse.x, this._mouse.y); return; }
      if (this.action === 'panel' && this.panel) this.panel.move(this._mouse.x, this._mouse.y);
    };
    this._onMouseDown = () => {
      if (this.pausePanel) { this.pausePanel.click(); return; }
      if (this.action === 'panel' && this.panel) {
        const id = this.panel.click();
        if (id != null) {
          this.controlType = ['mouse', 'ortho', 'standard'][id];   // souris / clavier A / clavier B
          this._saveControlPref(this.controlType);
        }
        return;
      }
      this.click = true;
    };
    this._onMouseUp = () => { this.click = false; };
    // On écoute sur le conteneur, pas sur le canvas : les cartes du jeu sont posées
    // par-dessus, et dans le Flash le serpent suit le curseur même quand il les survole
    // (les événements des cartes remontent jusqu'ici par bouillonnement).
    // sortir le curseur du jeu en mode souris met en pause ; la perte de focus de la
    // fenêtre aussi, quel que soit le mode (stage.addEventListener(DEACTIVATE) du source)
    this._onMouseLeave = () => {
      if (this.controlType === 'mouse') this._autoPause();
    };
    this._onBlur = () => { this._autoPause(); };
    this._surface = this.canvas.parentElement || this.canvas;
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    this._surface.addEventListener('mousemove', this._onMouseMove);
    this._surface.addEventListener('mousedown', this._onMouseDown);
    this._surface.addEventListener('mouseleave', this._onMouseLeave);
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('mouseup', this._onMouseUp);
  }
  _unbindControls() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    if (this._surface) {
      this._surface.removeEventListener('mousemove', this._onMouseMove);
      this._surface.removeEventListener('mousedown', this._onMouseDown);
      this._surface.removeEventListener('mouseleave', this._onMouseLeave);
      window.removeEventListener('blur', this._onBlur);
    }
    window.removeEventListener('mouseup', this._onMouseUp);
  }
  _layoutCardsDom() {
    // panneau des cartes en HTML (positionné autour du canvas), plus simple/net que du canvas
  }

  control() {
    // la pause est traitée en amont, dans update() : ici la partie avance toujours
    if (this.replayMode) { this._replayControl(); return; }
    const sn = this.snake;
    let left = false, right = false, thrust = false;
    const k = this._keys || {};
    if (this.controlType === 'mouse') {                 // CT_MOUSE : suit le pointeur
      const turn = this._mouse ? this.getMouseTurn(sn.x, sn.y, sn.angle) : 0;
      left = turn === -1; right = turn === 1;
      if (this.click) thrust = true;
    } else if (this.controlType === 'ortho') {          // CT_ORTHO (clavier A) : orientation absolue
      let ta = null;
      if (k.ArrowLeft) ta = -Math.PI;
      if (k.ArrowRight) ta = 0;
      if (k.ArrowUp) ta = -Math.PI / 2;
      if (k.ArrowDown) ta = Math.PI / 2;
      if (ta !== null) {
        let da = ta - sn.angle;
        while (da > Math.PI) da -= 2 * Math.PI;
        while (da < -Math.PI) da += 2 * Math.PI;
        if (da < -0.05) left = true;
        if (da > 0.05) right = true;
      }
      if (k.Space) thrust = true;
    } else {                                            // CT_STANDARD (clavier B) : rotation relative
      left = k.ArrowLeft; right = k.ArrowRight; thrust = k.ArrowUp;
    }
    if (left) { sn.turn(-1); this.recInput(1); }
    else if (right) { sn.turn(1); this.recInput(2); }
    else this.recInput(0);
    if (thrust) { sn.thrusting = true; this.recInput(3); }
    this.inter.setThrust(thrust);        // agite les grelots au clic
    for (const card of this.cardEvent) { card.action(); this.recInput(4 + card.id); }
    this.cardEvent = [];
  }
  recInput(n) { this.record[this.recordIndex++] = n; }
  // GM_REPLAY : dépile les codes enregistrés au lieu de lire les entrées (cf. Game.replay
  // du source). Un code de virage (0/1/2), puis tant que le suivant > 2 : thrust/cartes.
  _replayControl() {
    const rec = this.replayData, sn = this.snake;
    if (this.replayIndex >= rec.length) return;   // record épuisé (le serpent est déjà mort)
    const turn = rec[this.replayIndex++];
    if (turn === 1) sn.turn(-1);
    else if (turn === 2) sn.turn(1);
    // turn === 0 : tout droit
    let thrust = false;
    while (this.replayIndex < rec.length && rec[this.replayIndex] > 2) {
      const next = rec[this.replayIndex++];
      if (next === 3) { sn.thrusting = true; thrust = true; }
      else if (next >= 4 && next <= 9) { const c = this.cards[next - 4]; if (c) c.action(); }
    }
    this.inter.setThrust(thrust);
  }
  getMouseTurn(x, y, an) {
    if (!this._mouse) return 0;
    const dx = this._mouse.x - MARGIN - x, dy = this._mouse.y - TOP - y;
    const ta = Math.atan2(dy, dx);
    let da = ta - an;
    while (da > 3.14) da -= 6.28;
    while (da < -3.14) da += 6.28;
    const lim = 0.05;
    if (da < -lim) return -1;
    if (da > lim) return 1;
    return 0;
  }

  // ===== intro (Game.initIntro / updateIntro) =====
  _startBoardIntro() {
    this.panel = null;
    this.action = 'intro';
    this.introTimer = 0;
    this.introStep = 0;
  }
  updateIntro() {
    if (this.introStep === 0) {
      // le plateau monte (stage.root.y : TOP+400 -> TOP), le HUD descend (-14 -> 0)
      this.introTimer++;
      const lim = 20;
      const cc = this.introTimer / lim;
      const c = 0.5 - Math.cos(cc * Math.PI) * 0.5;
      this.stage.root.y = TOP + 400 * (1 - cc);
      this.inter.root.y = -Math.round(14 * (1 - c));
      if (this.introTimer >= lim) {
        this.introTimer = 0;
        this.introStep = 1;
        this.stage.root.y = TOP;
        this.inter.root.y = 0;
        this.snake.root.visible = true;   // le serpent apparaît avec le retournement
      }
    } else {
      // retourne les cartes une à une (flipIn -> onActive), puis lance la partie
      this.introTimer++;
      if (this.introTimer > 5) {
        this.introTimer = 0;
        let next = true;
        for (const c of this.cards) {
          if (!c.active) { next = false; c.flipIn(); break; }
        }
        if (next) this.initPlay();
      }
    }
  }
  initPlay() {
    this.action = 'play';
    this.playTime = Date.now();
    this.snake.dead = false;
    this.cardEvent = [];
  }
  // préférence de mode de contrôle persistée (SharedObject snake.controlType/Repeat)
  _readControlPref() {
    try { return JSON.parse(localStorage.getItem('snake_control')); } catch (e) { return null; }
  }
  _saveControlPref(type) {
    let p = this._readControlPref();
    if (p && p.type === type) p.repeat = (p.repeat || 0) + 1; else p = { type, repeat: 0 };
    try { localStorage.setItem('snake_control', JSON.stringify(p)); } catch (e) { /* pas de storage */ }
  }

  // ===== pause =====
  // Game.togglePause : n'agit qu'en cours de partie (hors démo/replay) ; ouvre le
  // panneau, ou lance sa fermeture animée s'il est déjà là. La pause effective dure
  // tant que le panneau existe (update() sort tant que pausePanel est posé).
  togglePause() {
    if ((this.action !== 'play' || this.replayMode) && !this.pausePanel) return;
    if (!this.pausePanel) {
      this.pausePanel = new PausePanel(this.fonts, this);
      this.pause = true;
      // Panel.new : flash.ui.Mouse.show() — le curseur natif revient pendant la pause,
      // les grelots restent posés là où ils étaient (comme dans le jeu d'origine)
      if (this.inter) this.inter.showCursor();
      return;
    }
    this.pausePanel.fadeOut();
  }
  // Game.onDeactivate : pause automatique (perte de focus, sortie du curseur en souris)
  _autoPause() {
    if (!this.pausePanel && !this.replayMode && this.action === 'play') this.togglePause();
  }
  // Pause.toggleControls : fait tourner souris -> clavier A -> clavier B et persiste
  cycleControl() {
    const order = ['mouse', 'ortho', 'standard'];
    this.controlType = order[(order.indexOf(this.controlType) + 1) % 3];
    this._saveControlPref(this.controlType);
  }
  // Game.setGore : sang rouge <-> vert (recolore le spritesheet fx, comme replaceCol)
  setGore(flag, save = false) {
    if (flag == null) flag = true;
    if (flag === this.gore) return;
    this.gore = flag;
    this.bloodColor = flag ? 0xCC0000 : 0xCCFF88;
    if (Gfx.bmpFx) {
      if (flag) Gfx.replaceCol(Gfx.bmpFx, 0xCCFF88, 0xC50202);
      else Gfx.replaceCol(Gfx.bmpFx, 0xC50202, 0xCCFF88);
    }
    if (save) { try { localStorage.setItem('snake_gore', flag ? '1' : '0'); } catch (e) { /* - */ } }
  }

  // ===== fin de partie =====
  shake(dx, dy, fr = 0.5) { this.shaker = { dx, dy, fr }; }
  updateShake() {
    if (this.mtimer % 2 === 0) return;
    this.screen.x = this.shaker.dx;
    this.screen.y = this.shaker.dy;
    this.shaker.dx *= -this.shaker.fr;
    this.shaker.dy *= -this.shaker.fr;
    if (Math.abs(this.shaker.dx) + Math.abs(this.shaker.dy) < 1) {
      this.shaker = null;
      this.screen.x = this.screen.y = 0;
    }
  }
  gameover() {
    if (this.action !== 'play') return;
    // frutibarre au moment de la mort (quête « finir avec plus de 60 % ») ; le rejeu
    // serveur lit la même valeur à la sortie de sa boucle de jeu
    this.frutiEnd = this.frutipowerMax ? this.frutipower / this.frutipowerMax : 0;
    this.stopPlay();
    this.action = 'gameover';
    this._goTimer = 0;
    this.inter.restoreCursor();     // rend le curseur natif (grelots cachés) pour l'écran de fin
    // Game.gameover : grosse tache de sang sous la tête au moment de l'impact
    // (mur ou morsure), avant que le corps ne se désagrège dans updateGameover.
    if (this.snake) {
      this.snake.fxBloodSpot(0);
      this.snake.fxBloodDrop(this.snake.x, this.snake.y, 16, 6);
    }
    // Game.gameover : ANKH ressuscite une fois (fx/Ankh)
    if (this.have('ANKH', true)) new PFX.Ankh();
  }
  stopPlay() {
    this.playTime = Date.now() - this.playTime;
    for (const c of this.cards) c.onDeath();
    // Game.stopPlay : coupe la boucle de jeu (updatePlay). Sans ça, la carte Sortie tue le
    // serpent puis updatePlay rappelle snake.update() sur un serpent détruit -> plantage.
    // (gameover() remet aussitôt action='gameover' ; Sortie laisse null et tourne via les effets.)
    this.action = null;
  }
  // fx/Ankh : la partie repart après la désagrégation complète du corps
  resurrect() {
    this.snake.dead = false;
    this.action = 'play';
    this._goTimer = 0;
  }
  updateGameover() {
    this._goTimer++;
    this.snake.death();
    if (this._goTimer >= 40 && this.snake.queue.length === 0) this.startExit();
  }

  // Game.endGame case 0 : fondu de toute la scène vers green_1 sur 50 images, le HUD
  // glisse vers le haut et les cartes s'écartent, AVANT l'apparition du débriefing.
  startExit() {
    if (this.action === 'exit' || this.action === 'debriefing') return;
    this.action = 'exit';
    this.exitTimer = 0;
    this.exitFade = 0;
    this._endReady = false;
    this._endData = null;
    if (this.onExit) this.onExit();   // laisse la page estomper les cartes/HUD en HTML
    this.endGame();                    // requête réseau lancée en tâche de fond
  }
  updateExit() {
    this.exitTimer++;
    const c = mm(0, this.exitTimer / 50, 1);
    this.exitFade = c;
    if (this.inter) this.inter.root.y = -Math.round(c * 16);
    // le débriefing n'apparaît qu'une fois le fondu terminé ET les données reçues
    if (this.exitTimer >= 50 && this._endReady) this.initDebriefing(this._endData);
  }
  async endGame() {
    this.gameLog.score = this.score;
    // en replay : on ne renvoie RIEN au serveur (pas de nouveau score) et on passe
    // directement au débriefing avec le score rejoué (cf. source GM_REPLAY -> debriefing).
    if (this.replayMode) {
      this._endData = { progression: [], err: 0, replay: true };
      this._endReady = true;
      return;
    }
    const bytes = new Uint8Array(this.record.slice(0, this.recordIndex));
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    const recordB64 = btoa(bin);
    let data;
    try {
      data = await api('/game/end', {
        method: 'POST',
        body: { id: this.id, score: this.score, fruits: this.gameLog.fruits, record: recordB64, pt: this.playTime,
          fruti: this.frutiEnd || 0,
          // frutibarre maximale atteinte (quête Brouette : 80 %), même calcul que le rejeu
          frutiMax: this.frutipowerMax ? this.gameLog.frutipowerMax / this.frutipowerMax : 0 },
      });
    } catch (e) {
      data = { err: 1, progression: [] };
    }
    this._endData = data;
    this._endReady = true;
  }

  // ===== débriefing =====
  initDebriefing(data) {
    this.gameLog.score = this.score;
    if (this.onEnd) this.onEnd({ ...data, gameLog: this.gameLog });
    if (!this.fonts) return;   // sans les polices, on laisse la main à l'appelant

    // trois calques de fruits qui tombent, teintés en profondeur (cf. Game.debriefing)
    const color = Gfx.col('green_1');
    this.fallers = [];
    const max = 3;
    for (let i = 0; i < max; i++) {
      this.fallers.push(new FruitFaller(MCW, MCH, (1 - i / max) * 0.75, color));
    }
    this.debrief = new Debriefing(this.fonts, data, this.gameLog, () => location.reload());
    this.action = 'debriefing';
    this.mtimer = 0;

    this._onDebriefClick = (e) => {
      const r = this.canvas.getBoundingClientRect();
      const nx = (e.clientX - r.left) / 2, ny = (e.clientY - r.top) / 2;
      if (this.debrief.hitButton(nx, ny)) this.debrief.onReplay();
    };
    this._onDebriefMove = (e) => {
      const r = this.canvas.getBoundingClientRect();
      const nx = (e.clientX - r.left) / 2, ny = (e.clientY - r.top) / 2;
      const hit = this.debrief.hitButton(nx, ny);
      this.debrief.setHover(hit);          // effet enfoncé du bouton (But.over/out)
      this.canvas.style.cursor = hit ? 'pointer' : 'default';
    };
    this.canvas.addEventListener('click', this._onDebriefClick);
    this.canvas.addEventListener('mousemove', this._onDebriefMove);
  }

  renderDebriefing() {
    const ctx = this.screen.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = cssCol(Gfx.col('green_1'));
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    for (const f of this.fallers) f.render(ctx);
    this.debrief.render(ctx);
  }

  kill() { this.destroy(); }
}
