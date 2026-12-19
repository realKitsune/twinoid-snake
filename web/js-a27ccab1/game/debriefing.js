// Port de Debriefing.hx : panneau de fin de partie de 160x200 (unités natives),
// affiché progressivement — score, statistiques, bonus ramassés, puis progression
// de l'encyclopéfruit — et bouton « rejouer ».
import { Gfx } from './gfx.js';
import { t } from '../tidbar.js';
import { brighten, cssCol } from './engine.js';

const WIDTH = 160;
const HEIGHT = 200;
const TEMPO = 3;
// 04b03 n'a pas d'accents (rendrait un glyphe de remplissage) : « ramasses » sans accent
const STATS = [t('temps de jeu'), t('fruits ramasses'), t('frutibar maximum'), t('longueur maximum'), t('jetons gagnes')];
/* Debriefing.addFruit : le niveau est un champ BLANC coiffé d'un GlowFilter coloré —
   c'est le halo qui porte la couleur du palier, pas le texte. Deux teintes viennent de
   la palette du jeu, donc lecture différée (Gfx.pal n'est rempli qu'après initGfx). */
const lvlColors = () => [Gfx.col('green_2'), 0xFFAA00, Gfx.col('red_0'), 0xBB0088, 0x0066CC];

// Debriefing.flashRect : rectangle blanc additif qui s'estompe (Part.timer = 10).
const FLASH_MAX = 10;
// majElement : fx.Flash(sp, 0.05, 1) — flash blanc sur le sprite qui apparaît.
const ITEM_FLASH_MAX = 8;
// But : marge horizontale interne du bouton + icône de lecture.
const BUT_MX = 6;
const BUT_ICON_W = 8;
const BUT_H = 12;

const BONUS_LIST = [
  'BONUS_DYNAMITE', 'BONUS_SCISSOR', 'BONUS_CHEST', 'BONUS_FLUTE', 'BONUS_GUITAR', 'BONUS_TRUMPET',
  'BONUS_RING', 'BONUS_PILLULE', 'BONUS_MOLECULE', 'BONUS_BIG_MOLECULE', 'BONUS_ROD', 'BONUS_MATCHES',
  'BONUS_GRAIN', 'BONUS_BELL', 'BONUS_SHIELD', 'BONUS_VIET', 'BONUS_AMULET_RED', 'BONUS_AMULET_GREEN',
  'BONUS_AMULET_BLUE', 'BONUS_CARD', 'BONUS_SHIELD_BLUE',
];

// silhouette blanche d'une découpe (pour le flash d'apparition), mise en cache
const _whiteCache = new Map();
function whiteFrame(fr, key) {
  if (_whiteCache.has(key)) return _whiteCache.get(key);
  const c = document.createElement('canvas');
  c.width = fr.sw;
  c.height = fr.sh;
  const cx = c.getContext('2d');
  cx.drawImage(fr.img, fr.sx, fr.sy, fr.sw, fr.sh, 0, 0, fr.sw, fr.sh);
  cx.globalCompositeOperation = 'source-in';
  cx.fillStyle = '#ffffff';
  cx.fillRect(0, 0, fr.sw, fr.sh);
  _whiteCache.set(key, c);
  return c;
}

function formatTime(ms) {
  const s = String(Math.floor(ms / 1000) % 60).padStart(2, '0');
  const m = String(Math.floor(ms / 60000) % 60).padStart(2, '0');
  const h = Math.floor(ms / 3600000);
  return h ? `${String(h).padStart(2, '0')}:${m}:${s}` : `${m}:${s}`;
}

export class Debriefing {
  constructor(fonts, data, log, onReplay) {
    this.fonts = fonts;
    this.data = data;
    this.log = log;
    this.onReplay = onReplay;

    this.x = Math.round((400 - WIDTH) * 0.5);
    this.y = Math.round((210 - HEIGHT) * 0.5);
    this.cy = 7;

    this.bands = [];        // bandes claires derrière certaines lignes
    this.lines = [];        // {type, ...} déjà révélés
    this.flashes = [];      // flashs blancs additifs (Debriefing.flashRect)
    this.progression = (data.progression || []).slice();
    this.tokensEarned = data.tokensEarned || 0;   // jetons crédités par /game/end (0 en partie d'essai)
    this.bonusLeft = (log.bonus || []).slice();

    this.statId = 0;
    this.step = 1;
    this.timer = 0;
    this.work = [];         // éléments de la section en cours
    this.maxElement = 0;
    this.button = null;
  }

  band(y, h) {
    const c = brighten(Gfx.col('green_0'), 20);
    this.bands.push({ y, h, color: c });
  }

  // Debriefing.flashRect : voile blanc additif de 10 images sur une zone
  flashRect(x, y, w, h) {
    this.flashes.push({ x, y, w, h, t: FLASH_MAX });
  }

  displayScore() {
    this.step++;
    this.timer = 5;
    const y = this.cy;
    this.lines.push({ type: 'score', y, text: String(this.log.score) });
    this.band(y + 4, 16);
    this.flashRect(0, y + 4, WIDTH, 16);
    this.cy += 25;
  }

  displayNextStat() {
    const id = this.statId++;
    const values = [
      formatTime(this.log.chrono),
      String(this.log.fruits.length),
      `${Math.floor(this.log.frutipowerMax)}%`,
      `${Math.floor(this.log.lengthMax)}cm`,
      String(this.tokensEarned),
    ];
    this.lines.push({ type: 'stat', y: this.cy, label: STATS[id], value: values[id] });
    this.flashRect(0, this.cy + 2, WIDTH, 8);
    this.cy += 8;
  }

  displaySection(name, max) {
    this.cy += 18;
    // titre descendu de 4px vers sa liste (la liste, elle, ne bouge pas)
    this.lines.push({ type: 'title', y: this.cy + 4, text: name });
    this.cy += 27;
    this.band(this.cy - 8, 16);
    this.flashRect(0, this.cy - 8, WIDTH, 16);
    this.step++;
    this.timer = 0;
    this.work = [];
    this.maxElement = max;
  }

  addBonus() {
    const id = this.bonusLeft.shift();
    this.work.push({ kind: 'bonus', gid: BONUS_LIST.indexOf(id), y: this.cy, flash: ITEM_FLASH_MAX });
    this.layout();
  }

  addFruit() {
    const o = this.progression.shift();
    this.work.push({ kind: 'fruit', gid: o.id, lvl: o.lvl, y: this.cy, flash: ITEM_FLASH_MAX });
    this.layout();
  }

  // centre les éléments de la section en cours (cf. Debriefing.centerFruits)
  layout() {
    const max = this.maxElement;
    const ma = 18;
    let ec = max > 1 ? (WIDTH - 2 * ma) / (max - 1) : 0;
    ec = Math.min(ec, 32);
    // Beaucoup de fruits : les « niv.x » (≈30px) se chevauchent dès que l'écart passe
    // sous leur largeur. On les alterne alors sur deux lignes (un sur deux descend de
    // 9px), sans toucher à la position des fruits eux-mêmes.
    const lblW = this.fonts.nokia.measure('niv.5') + 2;
    const alt = max > 1 && ec < lblW;
    this.work.forEach((w, i) => {
      w.x = Math.round(WIDTH * 0.5 + (i + 0.5 - max * 0.5) * ec);
      w.lblDy = alt && i % 2 === 1 ? 9 : 0;
    });
  }

  endDisplay() {
    const label = t('rejouer');
    const tw = this.fonts.nokia.measure(label);
    const ww = 2 * BUT_MX + tw + BUT_ICON_W;
    const cx = Math.round(WIDTH * 0.5);
    const top = HEIGHT - 20;
    this.button = { label, cx, top, ww, hh: BUT_H, hover: false };
    this.flashRect(Math.round(cx - ww / 2), top, ww, BUT_H);
  }

  update() {
    // avance des flashs (Part.timer--, fadeType 1)
    for (const f of this.flashes) f.t--;
    if (this.flashes.some(f => f.t <= 0)) this.flashes = this.flashes.filter(f => f.t > 0);
    for (const it of this.allItems()) if (it.flash > 0) it.flash--;

    switch (this.step) {
      case 1:
        if (this.timer-- <= 0) this.displayScore();
        break;
      case 2:
        if (--this.timer <= 0) {
          this.timer = TEMPO;
          this.displayNextStat();
          if (this.statId === STATS.length) {
            this.cy -= 10;
            this.shown = (this.shown || []).concat(this.work);
            this.displaySection(t('Bonus'), this.bonusLeft.length);
          }
        }
        break;
      case 3:
        if (--this.timer <= 0) {
          this.timer = TEMPO;
          if (this.bonusLeft.length === 0) {
            this.shown = (this.shown || []).concat(this.work);
            this.displaySection(t('Progression Encyclopefruit'), this.progression.length);
          } else this.addBonus();
        }
        break;
      case 4:
        if (--this.timer <= 0) {
          this.timer = TEMPO;
          if (this.progression.length === 0) {
            this.shown = (this.shown || []).concat(this.work);
            this.step++;
            this.endDisplay();
          } else this.addFruit();
        }
        break;
      default:
        break;
    }
  }

  allItems() {
    return (this.shown || []).concat(this.work);
  }

  setHover(h) {
    if (this.button) this.button.hover = h;
  }

  // clic dans le repère natif (400x210)
  hitButton(nx, ny) {
    if (!this.button) return false;
    const b = this.button;
    const gx = this.x + b.cx, gyTop = this.y + b.top;
    return Math.abs(nx - gx) < b.ww / 2 && (ny - gyTop) >= 0 && (ny - gyTop) <= b.hh;
  }

  render(ctx) {
    const { f04b03, nokia, upheavel } = this.fonts;
    ctx.save();
    ctx.translate(this.x, this.y);

    ctx.fillStyle = cssCol(Gfx.col('green_0'));
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    for (const b of this.bands) {
      ctx.fillStyle = cssCol(b.color);
      ctx.fillRect(0, b.y, WIDTH, b.h);
    }

    const light = brighten(Gfx.col('green_0'), 50);
    for (const l of this.lines) {
      if (l.type === 'score') {
        // centrage vertical des chiffres dans la bande (l.y+4 .. +20), + ombre green_1
        const g0 = upheavel.glyphs['0'] || { y: 5, h: 10 };
        const drawY = Math.round(l.y + 4 + 8 - (g0.y + g0.h / 2));
        upheavel.draw(ctx, l.text, WIDTH * 0.5, drawY + 1, Gfx.col('green_1'), 0);
        upheavel.draw(ctx, l.text, WIDTH * 0.5, drawY, 0xFFFFFF, 0);
      } else if (l.type === 'stat') {
        // TextField : 2px de marge interne de chaque côté (cf. Vig/Cs.getField)
        f04b03.draw(ctx, l.label, 2, l.y, light, -1);
        f04b03.draw(ctx, l.value, WIDTH - 2, l.y, 0xFFFFFF, 1);
      } else if (l.type === 'title') {
        nokia.draw(ctx, l.text, WIDTH * 0.5, l.y, 0xFFFFFF, 0);
      }
    }

    for (const it of this.allItems()) {
      const store = it.kind === 'fruit' ? Gfx.fruits : Gfx.bonus;
      const fr = store.get(it.gid, 'main');
      if (fr) {
        const dx = Math.round(it.x - fr.sw / 2), dy = Math.round(it.y - fr.sh / 2);
        ctx.drawImage(fr.img, fr.sx, fr.sy, fr.sw, fr.sh, dx, dy, fr.sw, fr.sh);
        // flash blanc d'apparition (majElement : fx.Flash + glow)
        if (it.flash > 0) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = it.flash / ITEM_FLASH_MAX;
          ctx.drawImage(whiteFrame(fr, `${it.kind}:${it.gid}`), dx, dy);
          ctx.restore();
        }
      }
      if (it.kind === 'fruit') {
        const glow = lvlColors()[Math.min(it.lvl, 5) - 1] || 0xFFFFFF;
        nokia.drawGlow(ctx, `niv.${it.lvl}`, it.x, it.y + 11 + (it.lblDy || 0), 0xFFFFFF, 0, glow, 2);
      }
    }

    if (this.button) {
      const b = this.button;
      const boxX = Math.round(b.cx - b.ww / 2);
      // au survol : le contenu descend de 1px et la ligne d'ombre disparaît (But.over/out)
      const boxY = b.top + (b.hover ? 1 : 0);
      ctx.fillStyle = cssCol(Gfx.col('green_1'));
      ctx.fillRect(boxX, boxY, b.ww, b.hh);
      if (!b.hover) {
        ctx.fillStyle = cssCol(Gfx.col('green_2'));
        ctx.fillRect(boxX, boxY + b.hh, b.ww, 1);
      }
      // icône de lecture (icon_play) à gauche
      ctx.fillStyle = cssCol(0xFF5555);
      const ax = boxX + BUT_MX, ay = boxY + b.hh / 2;
      ctx.beginPath();
      ctx.moveTo(ax, ay - 4); ctx.lineTo(ax + 6, ay); ctx.lineTo(ax, ay + 4);
      ctx.closePath(); ctx.fill();
      // libellé nokia, centré verticalement dans la boîte de 12px
      nokia.draw(ctx, b.label, boxX + BUT_MX + BUT_ICON_W, boxY + 2, 0xFFFFFF, -1);
    }

    // flashs par-dessus tout (blanc additif)
    for (const f of this.flashes) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.max(0, f.t / FLASH_MAX);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(f.x, f.y, f.w, f.h);
      ctx.restore();
    }

    ctx.restore();
  }
}

export { WIDTH as DEBRIEF_WIDTH, HEIGHT as DEBRIEF_HEIGHT };
