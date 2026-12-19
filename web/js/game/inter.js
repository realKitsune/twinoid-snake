// Port de Inter.hx + Frutibar.hx : HUD de la partie (score, chrono, boucliers, frutibarre).
// Score et chrono sont dessinés sur le canvas avec les polices du jeu — comme le source :
//   score = pix.Text(Gfx.fontD)          police pixel « chunky », ombre vert foncé
//   timer = Cs.getField(..., "04b03")     police pixel fine, avec les deux-points
import { DObj, Extendable, BitmapText, Sprite, mm } from './engine.js';
import { Gfx } from './gfx.js';
import { R } from './ctx.js';

const SHADOW = 0x004400;   // DropShadowFilter(1, 90°, 0x004400) du source

// Une seule modification vs l'original : le score compte 7 chiffres au lieu de 6.
// Les boucliers et la frutibarre sont donc décalés vers la droite de la largeur d'un
// chiffre (D), pour se rapprocher du timer — qui, lui, ne bouge pas.
const SCORE_DIGITS = 7;
const D = Gfx.fontD ? Gfx.fontD.cw + 1 : 6;   // largeur d'un chiffre de fontD (cw + ec)

class Frutibar extends DObj {
  constructor(w) {
    super();
    this.totalWidth = w - 8;
    this.bg = new Extendable(Gfx.main.get(0, 'frutibar_bg'), 4, 8);
    this.bar = new Extendable(Gfx.main.get(0, 'frutibar'), 4, 9);
    this.addChild(this.bg);
    this.addChild(this.bar);
    this.bg.setWidth(this.totalWidth);
  }
  set(c) { this.bar.setWidth(mm(0, c, 1) * this.totalWidth); }
  update() {}
}

export class Inter {
  constructor() {
    const g = R.game;
    R.inter = this;
    this.root = new DObj();
    g.dm.add(this.root, 2 /* Game.DP_INTER */);
    this.root.x = 56; // Game.MARGIN
    this.root.y = -100;
    this.width = R.stage.width;
    this.timerStr = '00:00';

    // score : fontD, ombre vert foncé 1px vers le bas, léger rebond au changement
    this.scoreText = new BitmapText(Gfx.fontD);
    this.scoreText.ec = 1;                    // score.ec += 1
    const score = new DObj();
    // BitmapText dessine le glyphe CENTRÉ sur DObj.y ; les boucliers (6x8 à y=2)
    // couvrent les rangées 2..9 (centre 5.5). On centre donc le score à 5.5.
    score.x = 0; score.y = 5.5;
    score.draw = (ctx) => {
      ctx.save(); ctx.translate(0, 1);
      this.scoreText.tint = { coef: 1, color: SHADOW };
      this.scoreText.draw(ctx);
      ctx.restore();
      this.scoreText.tint = { coef: 1, color: 0xFFFFFF };
      this.scoreText.draw(ctx);
      this.scoreText.update();               // fait avancer le rebond (setWave)
    };
    this.root.addChild(score);

    // chrono : police 04b03, aligné à GAUCHE à x = width - 28 (Cs : timer.x = width-tw,
    // tw=28), exactement comme le source — position fixe qui ne bouge pas.
    const timer = new DObj();
    timer.x = this.width - 28; timer.y = 3;
    timer.draw = (ctx) => {
      const f = g.fonts && g.fonts.f04b03;
      if (!f) return;
      f.draw(ctx, this.timerStr, 0, 0 + 1, SHADOW, -1);
      f.draw(ctx, this.timerStr, 0, 0, 0xFFFFFF, -1);
    };
    this.root.addChild(timer);

    // boucliers, décalés d'un chiffre vers la droite
    this.shields = [];
    let x = 40 + D;
    for (let i = 0; i < g.shieldMax; i++) {
      const sp = new DObj();
      const idx = i;
      sp.draw = (ctx) => drawEl(ctx, Gfx.main.get(this._shieldFrame(idx), 'shield'));
      sp.x = x; sp.y = 2;
      this.root.addChild(sp);
      x += 8;
      this.shields.push(sp);
    }
    x += 1;

    this.frutibar = new Frutibar(this.width - 100);
    this.frutibar.x = x;
    this.frutibar.y = 2;
    this.root.addChild(this.frutibar);
    this.majFrutipower(0);
    this.majScore();
  }
  _shieldFrame(i) {
    const g = R.game;
    let count = g.shield;
    const coef = g.shieldCoef;
    for (let k = 0; k < i; k++) if (count > 0) count--;
    if (count > 0) return 9;
    if (i === Math.floor(g.shield)) return Math.floor(coef * 9);
    return 0;
  }
  majShields() { /* recalculé au rendu via _shieldFrame */ }
  majFrutipower(c) { this.frutibar.set(c); }
  majScore() {
    let str = String(R.game.score);
    while (str.length < SCORE_DIGITS) str = '0' + str;
    this.scoreText.setText(str);
    if (R.game.score !== 0) this.scoreText.setWave(0, 2, 40, 90, 0.8);
  }
  updateChrono(time) {
    this.timerStr = formatTime(time);
    R.game.gameLog.chrono = time;
  }
  // Inter.updateMouseIcon : en mode souris, les grelots jaunes remplacent le curseur,
  // suivent le pointeur (bornés à l'arène) et masquent le curseur natif.
  updateMouseIcon() {
    const g = R.game, st = R.stage;
    const wrap = g.canvas && g.canvas.parentElement;
    // la mort arrive au milieu d'updatePlay (snake.update) : gameover() a déjà rendu le
    // curseur natif, l'appel qui suit ne doit pas le re-cacher pour l'écran de fin
    if (g.controlType !== 'mouse' || g.replayMode || g.action !== 'play') {   // pas de grelots en replay (GM_REPLAY)
      if (this.mouseIcon) this.mouseIcon.visible = false;
      if (wrap) wrap.classList.remove('mouse-hidden');
      return;
    }
    if (!this.mouseIcon) {
      this.mouseIcon = new Sprite();
      this.mouseIcon.setAnim(Gfx.main.getAnim('mouse_icon'));
      this.mouseIcon.anim.stop();
      st.dm.add(this.mouseIcon, 8 /* Stage.DP_FX */);
    }
    const m = g._mouse;
    if (!m) { this.mouseIcon.visible = false; if (wrap) wrap.classList.remove('mouse-hidden'); return; }
    // coordonnées locales au stage (posé en MARGIN=56, TOP=12)
    let x = m.x - 56, y = m.y - 12;
    const inArena = x >= 0 && x <= st.width && y >= 0 && y <= st.height;
    this.mouseIcon.x = mm(0, x, st.width);
    this.mouseIcon.y = mm(0, y, st.height);
    this.mouseIcon.visible = true;
    this.mouseIcon.update();                       // avance l'anim si elle joue
    if (wrap) wrap.classList.toggle('mouse-hidden', inArena);
  }
  // setThrust : au clic (accélération), les grelots s'agitent + flash blanc périodique
  setThrust(flag) {
    if (!this.mouseIcon || !this.mouseIcon.anim) return;
    if (flag) this.mouseIcon.anim.playSpeed = 1;
    else { this.mouseIcon.anim.playSpeed = 0; this.mouseIcon.anim.cursor = 0; }
  }
  // pause : Panel.new() fait flash.ui.Mouse.show() — le curseur natif revient, mais les
  // grelots restent affichés, figés là où ils étaient (le jeu ne les met plus à jour)
  showCursor() {
    const wrap = R.game.canvas && R.game.canvas.parentElement;
    if (wrap) wrap.classList.remove('mouse-hidden');
  }
  // à la mort : on cache les grelots et on rend le curseur natif (pour cliquer « rejouer »)
  restoreCursor() {
    if (this.mouseIcon) this.mouseIcon.visible = false;
    const wrap = R.game.canvas && R.game.canvas.parentElement;
    if (wrap) wrap.classList.remove('mouse-hidden');
  }
}

function formatTime(time) {
  const sec = String(Math.floor(time / 1000) % 60).padStart(2, '0');
  const min = String(Math.floor(time / 60000) % 60).padStart(2, '0');
  const h = Math.floor(time / (60000 * 60));
  if (h === 0) return `${min}:${sec}`;
  return `${String(h).padStart(2, '0')}:${min}:${sec}`;
}
function drawEl(ctx, frame) {
  if (!frame) return;
  ctx.drawImage(frame.img, frame.sx, frame.sy, frame.sw, frame.sh, 0, 0, frame.sw, frame.sh);
}
