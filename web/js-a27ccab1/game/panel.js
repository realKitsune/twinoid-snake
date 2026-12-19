// Port de Cs.getLoadingBox + Panel.hx + panel/Control.hx : la boîte de chargement
// (« chargement » + barre animée) et la fenêtre de choix du mode de déplacement qui
// grossit depuis le centre, montre l'illustration/les boutons, puis rétrécit.
// Tout est rendu en coordonnées NATIVES (400x210) ; l'appelant applique l'échelle x2.
import { Gfx } from './gfx.js';
import { t } from '../tidbar.js';

const MCW = 400, MCH = 210;
const MARGIN = 56;

// Lang.hx
const CHOOSE_CONTROL = t('choisissez votre mode déplacement :');
const CONTROL_NAMES = [t('souris'), t('clavier A'), t('clavier B')];
// Lang.DESC_CONTROL : [0] souris, [1] clavier A (orientation absolue), [2] clavier B (rotation)
const DESC_CONTROL = [
  t('Le serpent suit le pointeur de la souris. Utiliser le clic gauche pour accélérer.'),
  t('Flèche haut bas gauche et droite pour choisir l\'orientation du serpent. Barre espace pour accélérer.'),
  t('Flèches gauche et droite de votre clavier pour faire pivoter le serpent. Flèche haut pour accélérer.'),
];
const LOADING = t('chargement');

// Panel.setWindow : le carré blanc/vert grossit (coef²) depuis le centre
function drawPanelWindow(ctx, pww, phh, coef) {
  coef = coef * coef;
  const ww = Math.round(pww * 0.5 * coef);
  const hh = Math.round(phh * 0.5 * coef);
  const cx = MCW * 0.5, cy = MCH * 0.5;
  const rect = (col, mx, my, h) => {
    ctx.fillStyle = `#${(col >>> 0).toString(16).padStart(6, '0')}`;
    ctx.fillRect(cx - mx, cy - my, mx * 2, h != null ? h : my * 2);
  };
  rect(0xFFFFFF, ww + 2, hh + 2);
  rect(Gfx.col('green_1'), ww + 1, hh + 1);
  rect(Gfx.col('green_0'), ww, hh);
  // bandeau de titre blanc en haut
  rect(0xFFFFFF, ww + 1, hh + 1, Math.round(14 * coef));
}

function drawFrame(ctx, fr, cx, cy) {
  if (!fr) return;
  ctx.drawImage(fr.img, fr.sx, fr.sy, fr.sw, fr.sh,
    Math.round(cx - fr.sw / 2), Math.round(cy - fr.sh / 2), fr.sw, fr.sh);
}

// Cs.getLoadingBox : « chargement » (nokia blanc) + anim loading_bar, centré.
export class LoadingBox {
  constructor(fonts) { this.fonts = fonts; this.timer = 0; }
  update() { this.timer++; }
  render(ctx) {
    const cx = MCW * 0.5, cy = MCH * 0.5;
    const frame = Math.floor(this.timer / 2) % 5;      // addAnim vitesse 2
    drawFrame(ctx, Gfx.main.get(frame, 'loading_bar'), cx, cy);
    this.fonts.nokia.draw(ctx, LOADING, cx, cy - 15 - 4, 0xFFFFFF, 0);
  }
}

// panel/Pause.hx : « jeu en pause » — réglage du mode de contrôle, du sang, reprise.
// Mêmes cotes que le source : fenêtre 100x110, sections à y=70/100, « reprendre » à 144.
const PAUSE_TITLE = t('jeu en pause');
const PAUSE_OFF = t('reprendre');
const CONTROL = t('controles');
const GORE = t('sang');
const YES = t('oui'), NO = t('non');
const BUT_MX = 6;                       // But.hx : marge horizontale du bouton

export class PausePanel {
  constructor(fonts, game) {
    this.fonts = fonts;
    this.game = game;
    this.pww = 100; this.phh = 110;
    this.step = 0; this.coef = 0;
    this.hover = -1;
    this.done = false;
    // trois But : contrôle (libellé variable), sang (oui/non), reprendre (avec icône)
    this.buts = [
      { id: 'control', y: 84 },
      { id: 'gore', y: 114 },
      { id: 'resume', y: 144, icon: true },
    ];
  }

  _label(b) {
    if (b.id === 'control') return CONTROL_NAMES[['mouse', 'ortho', 'standard'].indexOf(this.game.controlType)];
    if (b.id === 'gore') return this.game.gore ? YES : NO;
    return PAUSE_OFF;
  }
  // But.setTitle : ww = 2*mx + largeur du texte (+8 si icône)
  _width(b) {
    return 2 * BUT_MX + Math.ceil(this.fonts.nokia.measure(this._label(b))) + (b.icon ? 8 : 0);
  }

  move(mx, my) {
    if (this.step !== 1) { this.hover = -1; return; }
    this.hover = this.buts.findIndex(b => {
      const ww = this._width(b);
      return mx >= MCW * 0.5 - ww * 0.5 && mx < MCW * 0.5 + ww * 0.5 && my >= b.y && my < b.y + 12;
    });
  }
  click() {
    if (this.step !== 1 || this.hover < 0) return;
    const b = this.buts[this.hover];
    if (b.id === 'control') this.game.cycleControl();     // Pause.toggleControls
    else if (b.id === 'gore') this.game.setGore(!this.game.gore, true);  // Pause.toggleGore
    else this.fadeOut();                                  // UN PAUSE
  }
  fadeOut() {
    if (this.step !== 1) return;
    this.step = 2; this.coef = 0;
  }

  update() {
    switch (this.step) {
      case 0:
        this.coef = Math.min(this.coef + 0.1, 1);
        if (this.coef === 1) this.step = 1;
        break;
      case 1:
        break;
      case 2:
        this.coef = Math.min(this.coef + 0.1, 1);
        if (this.coef === 1) this.done = true;            // Panel.kill
        break;
    }
  }

  render(ctx) {
    const c = this.step === 2 ? 1 - this.coef : this.coef;
    drawPanelWindow(ctx, this.pww, this.phh, c);
    if (this.step !== 1) return;

    const { nokia } = this.fonts;
    const cx = MCW * 0.5;
    nokia.draw(ctx, PAUSE_TITLE, cx, MCH * 0.5 - this.phh * 0.5 + 1, Gfx.col('green_1'), 0);

    // sections (Pause.getSect : nokia blanc, centré)
    nokia.draw(ctx, CONTROL, cx, 72, 0xFFFFFF, 0);
    nokia.draw(ctx, GORE, cx, 102, 0xFFFFFF, 0);

    // But.hx : rectangle green_1, ombre green_2 d'1px dessous ; au survol le bouton
    // s'enfonce d'1px et perd son ombre. Texte nokia blanc, icône icon_play éventuelle.
    const g1 = Gfx.col('green_1'), g2 = Gfx.col('green_2');
    this.buts.forEach((b, i) => {
      const ww = this._width(b);
      const bx = Math.round(cx - ww * 0.5);
      const by = b.y + (this.hover === i ? 1 : 0);
      ctx.fillStyle = `#${(g1 >>> 0).toString(16).padStart(6, '0')}`;
      ctx.fillRect(bx, by, ww, 12);
      if (this.hover !== i) {
        ctx.fillStyle = `#${(g2 >>> 0).toString(16).padStart(6, '0')}`;
        ctx.fillRect(bx, by + 12, ww, 1);
      }
      let tx = bx + BUT_MX - 1;
      if (b.icon) {
        drawFrame(ctx, Gfx.main.get(0, 'icon_play'), bx + BUT_MX + 4, by + 6);
        tx += 9;
      }
      nokia.draw(ctx, this._label(b), tx, by + 2, 0xFFFFFF, -1);
    });
  }
}

// Panel.hx (fenêtre) + panel/Control.hx (contenu du choix de mode)
export class ControlPanel {
  constructor(fonts, onDone) {
    this.fonts = fonts;
    this.onDone = onDone;
    this.pww = 200; this.phh = 150;
    this.step = 0; this.coef = 0;
    this.selected = 0;                 // souris par défaut (buts[auto].select)
    this.hover = -1;
    this.buts = [0, 1, 2].map(id => ({
      id, x: MCW * 0.5 + (id - 1.5) * (60 + 2) + 1, y: 120, w: 60, h: 12,
    }));
    this.done = false;
  }

  // interactions (coordonnées natives)
  move(mx, my) {
    if (this.step !== 1) return;
    this.hover = this.buts.findIndex(b => mx >= b.x && mx < b.x + b.w && my >= b.y && my < b.y + b.h);
    if (this.hover >= 0) this.selected = this.hover;   // survol -> sélection (ControlBut.update)
  }
  click() {
    // validate (Control) : descId est fixé dès l'affichage (souris par défaut), donc un
    // clic n'importe où valide le mode sélectionné puis lance le rétrécissement
    if (this.step !== 1) return;
    this.step = 2; this.coef = 0;
    return this.buts[this.selected].id;   // 0=souris (seul implémenté pour l'instant)
  }

  update() {
    switch (this.step) {
      case 0:
        this.coef = Math.min(this.coef + 0.1, 1);
        if (this.coef === 1) this.step = 1;
        break;
      case 1:
        break;
      case 2:
        this.coef = Math.min(this.coef + 0.1, 1);
        if (this.coef === 1) { this.done = true; if (this.onDone) this.onDone(); }
        break;
    }
  }

  render(ctx) {
    const c = this.step === 2 ? 1 - this.coef : this.coef;
    drawPanelWindow(ctx, this.pww, this.phh, c);
    if (this.step !== 1) return;   // contenu affiché seulement une fois la fenêtre ouverte

    const { nokia } = this.fonts;
    const cx = MCW * 0.5;
    // titre (nokia green_1) dans le bandeau blanc
    nokia.draw(ctx, CHOOSE_CONTROL, cx, MCH * 0.5 - this.phh * 0.5 + 1, Gfx.col('green_1'), 0);

    // illustration du mode sélectionné (art_control : souris=2, clavier A=3, clavier B=0)
    drawFrame(ctx, Gfx.main.get([2, 3, 0][this.selected], 'art_control'), cx, 80);

    // boutons de mode
    const red0 = Gfx.col('red_0');
    for (const b of this.buts) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = `#${(red0 >>> 0).toString(16).padStart(6, '0')}`;
      ctx.fillRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
      nokia.draw(ctx, CONTROL_NAMES[b.id], b.x + b.w * 0.5, b.y + 2, 0xFFFFFF, 0);
      if (b.id === this.selected) {
        // « light » : liseré + voile blanc additif (ControlBut.light, ADD alpha 0.25)
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.25;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4);
        ctx.restore();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.strokeRect(b.x - 1.5, b.y - 1.5, b.w + 3, b.h + 3);
      }
    }

    // description du mode sélectionné (nokia 0xDDFFAA), centrée sous les boutons
    const desc = DESC_CONTROL[this.selected];
    const words = desc.split(' ');
    const maxW = this.pww - 20;
    let line = '', y = 140;
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (nokia.measure(test) > maxW && line) {
        nokia.draw(ctx, line, cx, y, 0xDDFFAA, 0); y += nokia.height + 2; line = w;
      } else line = test;
    }
    if (line) nokia.draw(ctx, line, cx, y, 0xDDFFAA, 0);
  }
}
