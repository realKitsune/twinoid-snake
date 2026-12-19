// Port du client "fruit" (Main.hx + Vig.hx) : 8 vignettes de 219x48 par page,
// réparties en 2 colonnes de 4, triées par rang, rendues dans un canvas x2.
import { buildShell, requireLogin, api } from '../site.js';
import { t } from '../tidbar.js';
import { FRUITS, TAG_FR, EXPLIMIT } from '../data.js';
import { initGfx, Gfx } from '../game/gfx.js';
import { loadFonts } from '../game/bitmapfont.js';

const MCW = 440, MCH = 212;
const VIG_W = 219, VIG_H = 48, MARGIN = 2, PER_PAGE = 8, LINES = 4;
const LEFT = Math.round((MCW - (2 * VIG_W + MARGIN)) * 0.5);
const PAGE_MAX = Math.floor(FRUITS.length / PER_PAGE);

// palette de Vig.getField
const COL = [0xFFFFFF, 0xC7FF77, 0x319202, 0xFFDDDD, 0x52B31E];
const PROPS = [t('score'), t('vitamine'), t('nutrition'), t('conservation')];
// un TextField Flash réserve 2px de marge interne autour du texte : les x/y de
// Vig.hx en tiennent compte, il faut donc les décaler d'autant en rendu bitmap direct.
const TF = 2;

const img = (src) => new Promise((res, rej) => {
  const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src;
});

async function main() {
  const content = buildShell('encyclopefruit');
  await requireLogin(content);
  const [{ fruits }, , fonts, vigBg, arrows] = await Promise.all([
    api('/encyclo'), initGfx(), loadFonts(),
    img('img/ui_vig_bg.png'), img('img/ui_vig_arrows.png'),
  ]);

  // ordre d'affichage : par rang croissant (Main.sortData)
  const ordered = FRUITS.slice().sort((a, b) => a.rank - b.rank);

  content.innerHTML = `<div class="encyclo-wrap">
      <canvas id="enc" width="${MCW * 2}" height="${MCH * 2}"></canvas>
    </div>`;
  const canvas = document.getElementById('enc');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  let page = 0;
  let hovered = null;          // flèche survolée (But.over/out)
  // zones cliquables des 4 flèches : [dx, x] (cf. Main.initButtons)
  const buttons = [];
  for (let i = 0; i < 2; i++) {
    for (let n = 0; n < 2; n++) {
      const sens = n * 2 - 1;
      buttons.push({
        inc: sens * (1 + (1 - i) * 9),
        x: MCW * 0.5 + sens * (185 + i * 32),
        y: MCH - 6, frame: i, flip: sens,
      });
    }
  }

  function drawVig(fr, st, ox, oy) {
    const lvl = st.lvl;
    ctx.drawImage(vigBg, ox, oy);

    // jauge de stock (0..500) + compteur
    const coef = Math.min(st.eaten / EXPLIMIT[EXPLIMIT.length - 1], 1);
    const hh = Math.round(coef * 27);
    if (hh > 0) {
      ctx.fillStyle = '#fe4b4b';
      ctx.fillRect(ox + VIG_W - 11, oy + 47 - hh, 7, hh);
    }
    fonts.nokia.draw(ctx, String(st.eaten), ox + VIG_W - 26 + 14, oy + 6 + TF, COL[3], 0);

    // titre
    const known = lvl > 1;
    fonts.nokia.draw(ctx, known ? fr.name : t('fruit inconnu'), ox + TF, oy - 2 + TF, COL[known ? 0 : 4], -1);

    // numéro dans l'encyclopédie
    fonts.f04b03.draw(ctx, `no.${fr.rank + 1}`, ox + 194 - TF, oy + 8 + TF, COL[2], 1);

    // fruit (ombre teintée dessous, ou entièrement teinté si inconnu)
    const g = Gfx.fruits.get(fr.gid, 'main');
    const fx = ox + 19 - g.sw / 2, fy = oy + 29 - g.sh / 2;
    if (lvl === 0) {
      drawTinted(g, fx, fy, 0x52B31E);
    } else {
      drawTinted(g, fx + 2, fy + 2, 0x52B31E);
      ctx.drawImage(g.img, g.sx, g.sy, g.sw, g.sh, fx, fy, g.sw, g.sh);
    }

    // statistiques
    if (lvl >= 3) {
      const score = Math.floor(avgScore(fr.rank) * fr.score * 0.1);
      const vals = [String(score), `${fr.vit} mg`, t('%1 calories', fr.cal), `${fr.sta} sec`];
      for (let i = 0; i < 4; i++) {
        fonts.f04b03.draw(ctx, `${PROPS[i]} :`, ox + 38 + TF, oy + 9 + i * 7 + TF, COL[1], -1);
        fonts.f04b03.draw(ctx, vals[i], ox + 108 + TF, oy + 9 + i * 7 + TF, COL[0], -1);
      }
    }
    // attributs
    if (lvl >= 4) {
      fonts.f04b03.draw(ctx, fr.tags.map(t => TAG_FR[t]).join(','), ox + 38 + TF, oy + 38 + TF, COL[2], -1);
    }
  }

  const tintCache = new Map();
  function drawTinted(g, x, y, color) {
    const key = `${g.sx},${g.sy},${color}`;
    let c = tintCache.get(key);
    if (!c) {
      c = document.createElement('canvas');
      c.width = g.sw; c.height = g.sh;
      const cx = c.getContext('2d');
      cx.imageSmoothingEnabled = false;
      cx.drawImage(g.img, g.sx, g.sy, g.sw, g.sh, 0, 0, g.sw, g.sh);
      cx.globalCompositeOperation = 'source-atop';
      cx.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
      cx.fillRect(0, 0, g.sw, g.sh);
      tintCache.set(key, c);
    }
    ctx.drawImage(c, Math.round(x), Math.round(y));
  }

  function render() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(2, 0, 0, 2, 0, 0);

    for (let n = 0; n < PER_PAGE; n++) {
      const i = page * PER_PAGE + n;
      if (i >= ordered.length) continue;
      const fr = ordered[i];
      const st = fruits[fr.gid] || { eaten: 0, lvl: 0 };
      drawVig(fr, st, LEFT + Math.floor(n / LINES) * (VIG_W + MARGIN), (n % LINES) * (VIG_H + MARGIN));
    }

    fonts.nokia.draw(ctx, t('page %1 / %2', page + 1, PAGE_MAX + 1), MCW * 0.5, MCH - 11 + TF, 0xCCCCCC, 0);

    for (const b of buttons) {
      const fw = 21, fh = 12;
      // 3 états par flèche (But.setState) : 0 repos (rose), 1 survol (rouge), 2 inactive
      const state = b === hovered ? 1 : 0;
      const sx = (b.frame * 3 + state) * fw;
      ctx.save();
      ctx.translate(b.x, b.y - fh / 2);
      ctx.scale(b.flip, 1);
      ctx.drawImage(arrows, sx, 0, fw, fh, -fw / 2, 0, fw, fh);
      ctx.restore();
    }
  }

  // repère la flèche sous le curseur (zone de But : 21x12 centrée)
  const buttonAt = (e) => {
    const r = canvas.getBoundingClientRect();
    const nx = (e.clientX - r.left) / 2, ny = (e.clientY - r.top) / 2;
    return buttons.find(b => Math.abs(nx - b.x) < 10.5 && Math.abs(ny - b.y) < 6) || null;
  };

  canvas.addEventListener('click', (e) => {
    const b = buttonAt(e);
    if (!b) return;
    page = Math.max(0, Math.min(PAGE_MAX, page + b.inc));
    render();
  });
  canvas.addEventListener('mousemove', (e) => {
    const b = buttonAt(e);
    canvas.style.cursor = b ? 'pointer' : 'default';
    if (b !== hovered) { hovered = b; render(); }
  });
  canvas.addEventListener('mouseleave', () => {
    if (hovered) { hovered = null; render(); }
  });

  render();
}

// DFruit.getFruitAverageScore
function avgScore(rank) {
  return Math.round(Math.pow(rank + 4, 1.5) / 10) * 10;
}

main().catch(e => console.error(e));
