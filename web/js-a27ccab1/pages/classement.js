// Port du client "score" (Inter.hx + Vig.hx) : cadre 440x210 affiché x2,
// colonne de sections à gauche, onglets de période en haut, 9 lignes par page.
import { buildShell, requireLogin, api } from '../site.js';
import { t } from '../tidbar.js';
import { initGfx, Gfx } from '../game/gfx.js';
import { loadFonts } from '../game/bitmapfont.js';
import { brighten, cssCol } from '../game/engine.js';

const W = 440, H = 210;
const MARGIN = 110;          // Inter.MARGIN : largeur de la colonne de gauche
const TAB_H = 10;            // hauteur de la barre d'onglets
const PAGE_MAX = 9;          // lignes par page
const VIG_W = 280, VIG_H = 22;
const TIME_INTERVAL = [t('Cette semaine'), t('Ce mois-ci'), t('Cette année')];
// couleurs de Vig.getField
const COL = [0xFFFFFF, 0xC7FF77, 0x319202, 0xFFDDDD];

// sections proposées : « classement global » s'ajoute à celles du jeu d'origine
// « mes archives » n'a pas d'onglets dans le jeu d'origine (Inter.isTabable) ;
// « classement global » en a ici car le serveur sait filtrer par période
const SECTIONS = [
  { id: 'top', label: t('classement global'), tabs: true },
  { id: 'friends', label: t('mes amis'), tabs: true },
  { id: 'archive', label: t('mes archives'), tabs: false },
];

const img = (src) => new Promise((res, rej) => {
  const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src;
});

async function main() {
  const content = buildShell('classement');
  await requireLogin(content);
  const [, fonts, atlas] = await Promise.all([
    initGfx(), loadFonts(), img('img/ui_score_bg.png'),
  ]);

  content.innerHTML = `<div class="score-wrap">
      <canvas id="score" width="${W * 2}" height="${H * 2}"></canvas>
    </div>`;
  const canvas = document.getElementById('score');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  let section = 0, tab = 0, page = 0, rows = [];
  let hoverSection = -1, hoverTab = -1, hoverScroll = -1, hoverReplay = -1;
  let replayMsg = '';
  const cardArt = {};
  const avatarArt = {};        // vignettes de cartes, chargées à la demande

  // découpes de l'atlas (Gfx.init du client score)
  const S = {
    vig: [0, 0, 40, 22],
    mask: [0, 22, 20, 20],
    slotOn: [40, 22, 20, 22],     // case contenant une carte
    slotOff: [60, 22, 20, 22],    // case vide
    replay: [40, 0, 20, 22],
    replayOn: [60, 0, 20, 22],
    scroll: [80, 0, 44, 44],
    scrollFast: [0, 44, 44, 20],
  };
  const blit = (s, x, y, w, h) =>
    ctx.drawImage(atlas, s[0], s[1], s[2], s[3], Math.round(x), Math.round(y), w || s[2], h || s[3]);

  // ---- boutons de défilement (Inter.initScrollButs)
  const scrollButtons = [];
  for (let n = 0; n < 2; n++) {
    const sens = n * 2 - 1;
    for (let i = 0; i < 2; i++) {
      scrollButtons.push({
        inc: (1 + i * 9) * sens, fast: i === 1, sens,
        x: W - 22, y: TAB_H + (H - TAB_H) * 0.5 + (59 + i * 31) * sens,
      });
    }
  }

  async function load() {
    const s = SECTIONS[section];
    rows = [];
    page = 0;
    if (s.id === 'friends') { render(); return; }   // pas de liste d'amis dans ce portage
    const r = await api(`/scores?section=${s.id}&period=${tab}`);
    rows = r.list || [];
    // avatars (users.avatar, commun aux trois jeux) ; sans avatar : celui de muxxu
    await Promise.all(rows.map(async o => {
      const key = o.avatar || 'img/avatar.gif';
      if (!avatarArt[key]) {
        try { avatarArt[key] = await img(key); } catch (e) { avatarArt[key] = null; }
      }
    }));
    // précharge les illustrations des cartes affichées
    const need = new Set();
    rows.forEach(o => (o.cards || []).slice(0, 6).forEach(i => need.add(i)));
    await Promise.all([...need].map(async i => {
      if (!cardArt[i]) {
        try { cardArt[i] = await img(`img/cards_full/card_${i}.png`); } catch (e) { /* ignore */ }
      }
    }));
    render();
  }

  function pageMax() { return Math.max(0, Math.ceil(rows.length / PAGE_MAX) - 1); }

  // ---- une ligne de classement (Vig.hx)
  function drawVig(o, pos, x, y) {
    ctx.save();
    ctx.translate(x, y);
    blit(S.vig, 0, 0);

    // rang, centré dans la pastille
    fonts.nokia.draw(ctx, String(pos + 1), 9, 5 + 2, COL[1], 0);
    // avatar dans la case carrée de la vignette (x 20..39), lissé : ce n'est pas du pixel art
    const av = avatarArt[o.avatar || 'img/avatar.gif'];
    if (av) {
      ctx.save();
      ctx.beginPath(); ctx.rect(21, 2, 18, 18); ctx.clip();
      ctx.imageSmoothingEnabled = true;
      // recadrage centré (object-fit: cover) pour les images non carrées
      const side = Math.min(av.naturalWidth || av.width, av.naturalHeight || av.height);
      const sx = ((av.naturalWidth || av.width) - side) / 2, sy = ((av.naturalHeight || av.height) - side) / 2;
      ctx.drawImage(av, sx, sy, side, side, 21, 2, 18, 18);
      ctx.restore();
    }

    // pseudo et score
    fonts.f04b03.draw(ctx, o.name, 40 + 2, 0 + 2, COL[1], -1);
    fonts.nokia.draw(ctx, String(o.score), 40 + 2, 9 + 2, COL[0], -1);

    // emplacements de cartes : 6 cases de 20x22 alignées à droite
    const vx = VIG_W - 22 * 7;
    const cards = o.cards || [];
    for (let i = 0; i < 6; i++) {
      const cx = vx + i * 22;
      if (i < cards.length && cardArt[cards[i]]) {
        // l'illustration est recadrée dans la case (Vig : translate(-9,-10) sur l'art 37x43)
        ctx.save();
        ctx.beginPath();
        ctx.rect(cx, 0, 20, 22);
        ctx.clip();
        ctx.drawImage(cardArt[cards[i]], 3, 9, 37, 43, cx - 9, -10, 37, 43);
        ctx.restore();
        blit(S.slotOn, cx, 0);
      } else {
        blit(S.slotOff, cx, 0);
      }
    }

    // bouton « revoir »
    const on = hoverReplay === pos;
    blit(on ? S.replayOn : S.replay, VIG_W - 21, 0);
    ctx.restore();
  }

  function render() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(2, 0, 0, 2, 0, 0);

    // fond (Inter.initBg)
    ctx.fillStyle = cssCol(Gfx.col('green_1'));
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = cssCol(Gfx.col('green_0'));
    ctx.fillRect(0, 0, MARGIN, H);
    ctx.fillStyle = '#fff';
    ctx.fillRect(MARGIN, 0, 1, H);
    ctx.fillStyle = cssCol(brighten(Gfx.col('green_2'), -50));
    ctx.fillRect(MARGIN + 1, 0, 1, H);
    ctx.fillStyle = cssCol(brighten(Gfx.col('green_2'), -40));
    ctx.fillRect(MARGIN + 2, 0, W - (MARGIN + 2), TAB_H);

    // onglets de période (masqués pour les sections qui n'en ont pas)
    const tabsOn = SECTIONS[section].tabs;
    tabBoxes.length = 0;
    if (tabsOn) {
      const ww = 100;
      for (let id = 0; id < 3; id++) {
        const cx = MARGIN + 2 + (id + 0.5) * ww;
        const sel = id === tab, hov = id === hoverTab;
        ctx.fillStyle = cssCol(sel || hov ? Gfx.col('green_1') : Gfx.col('green_2'));
        ctx.fillRect(cx - ww / 2, 0, ww, TAB_H);
        fonts.nokia.draw(ctx, TIME_INTERVAL[id], cx, TAB_H * 0.5 - 4 + 2,
          sel ? 0xFFFFFF : (hov ? Gfx.col('green_2') : Gfx.col('green_1')), 0);
        tabBoxes.push({ id, x: cx - ww / 2, y: 0, w: ww, h: TAB_H });
      }
    }

    // sections, dans la colonne de gauche
    secBoxes.length = 0;
    const ec = Math.min(H / (SECTIONS.length + 1), 20);
    let y = Math.round((H - ec * (SECTIONS.length - 1)) * 0.5);
    y = Math.max(7, Math.min(30, y));
    SECTIONS.forEach((s, id) => {
      const sel = id === section, hov = id === hoverSection;
      const bw = MARGIN, bh = 12;
      const bx = MARGIN * 0.5 - bw / 2, by = y - bh / 2;
      if (sel) {                                   // liseré blanc + fond rouge
        ctx.fillStyle = '#fff';
        ctx.fillRect(bx, by - 1, bw, bh + 2);
        ctx.fillStyle = cssCol(Gfx.col('red_0'));
      } else {
        ctx.fillStyle = cssCol(hov ? brighten(Gfx.col('green_0'), 30) : Gfx.col('green_0'));
      }
      ctx.fillRect(bx, by, bw, bh);
      fonts.nokia.draw(ctx, s.label, MARGIN * 0.5, by + 2 + 2, sel ? 0xFFFFFF : 0xCCFF88, 0);
      secBoxes.push({ id, x: bx, y: by, w: bw, h: bh });
      y += Math.round(ec);
    });

    // lignes de la page courante
    replayBoxes.length = 0;
    const start = page * PAGE_MAX;
    for (let i = 0; i < PAGE_MAX; i++) {
      const o = rows[start + i];
      if (!o) break;
      const vy = 12 + i * VIG_H;
      drawVig(o, start + i, MARGIN + 4, vy);
      replayBoxes.push({ pos: start + i, id: o.id, x: MARGIN + 4 + VIG_W - 21, y: vy, w: 20, h: 22 });
    }

    if (SECTIONS[section].id === 'friends') {
      fonts.nokia.draw(ctx, t('Pas de liste d\'amis sur ce serveur.'),
        MARGIN + (W - MARGIN) * 0.5, H * 0.5 - 4, brighten(Gfx.col('green_0'), 50), 0);
    } else if (!rows.length) {
      fonts.nokia.draw(ctx, t('Aucun score enregistré.'),
        MARGIN + (W - MARGIN) * 0.5, H * 0.5 - 4, brighten(Gfx.col('green_0'), 50), 0);
    }
    if (replayMsg) {
      fonts.nokia.draw(ctx, replayMsg, MARGIN + (W - MARGIN) * 0.5, H - 14,
        brighten(Gfx.col('green_0'), 50), 0);
    }

    // flèches de défilement, estompées quand elles ne servent pas
    scrollButtons.forEach((b, i) => {
      const disabled = (b.sens < 0 && page === 0) || (b.sens > 0 && page >= pageMax());
      const s = b.fast ? S.scrollFast : S.scroll;
      ctx.save();
      ctx.globalAlpha = disabled ? 0.5 : 1;
      ctx.translate(b.x, b.y);
      ctx.scale(1, -b.sens);
      const frame = [s[0] + (hoverScroll === i && !disabled ? s[2] : 0), s[1], s[2], s[3]];
      ctx.drawImage(atlas, frame[0], frame[1], frame[2], frame[3],
        -s[2] / 2, -s[3] / 2, s[2], s[3]);
      ctx.restore();
    });
  }

  const secBoxes = [], tabBoxes = [], replayBoxes = [];

  // ---- interactions
  const at = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) / 2, y: (e.clientY - r.top) / 2 };
  };
  const inBox = (p, b) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;

  canvas.addEventListener('mousemove', (e) => {
    const p = at(e);
    const ps = hoverSection, pt = hoverTab, pc = hoverScroll, pr = hoverReplay;
    hoverSection = (secBoxes.find(b => inBox(p, b)) || { id: -1 }).id;
    hoverTab = (tabBoxes.find(b => inBox(p, b)) || { id: -1 }).id;
    hoverScroll = scrollButtons.findIndex(b => {
      const s = b.fast ? S.scrollFast : S.scroll;
      return Math.abs(p.x - b.x) < s[2] / 2 && Math.abs(p.y - b.y) < s[3] / 2;
    });
    const rb = replayBoxes.find(b => inBox(p, b));
    hoverReplay = rb ? rb.pos : -1;
    canvas.style.cursor = (hoverSection >= 0 || hoverTab >= 0 || hoverScroll >= 0 || hoverReplay >= 0)
      ? 'pointer' : 'default';
    if (ps !== hoverSection || pt !== hoverTab || pc !== hoverScroll || pr !== hoverReplay) render();
  });
  canvas.addEventListener('mouseleave', () => {
    hoverSection = hoverTab = hoverReplay = -1; hoverScroll = -1; render();
  });
  canvas.addEventListener('click', (e) => {
    const p = at(e);
    const s = secBoxes.find(b => inBox(p, b));
    if (s) { if (s.id !== section) { section = s.id; replayMsg = ''; load(); } return; }
    const t = tabBoxes.find(b => inBox(p, b));
    if (t) { if (t.id !== tab) { tab = t.id; load(); } return; }
    const si = scrollButtons.findIndex(b => {
      const ss = b.fast ? S.scrollFast : S.scroll;
      return Math.abs(p.x - b.x) < ss[2] / 2 && Math.abs(p.y - b.y) < ss[3] / 2;
    });
    if (si >= 0) {
      page = Math.max(0, Math.min(pageMax(), page + scrollButtons[si].inc));
      render();
      return;
    }
    // visionnage du replay : on ouvre l'arène en mode rejeu de cette partie
    const rb = replayBoxes.find(b => inBox(p, b));
    if (rb) location.href = 'arene?replay=' + encodeURIComponent(rb.id);
  });

  render();
  load();
}
main().catch(e => console.error(e));
