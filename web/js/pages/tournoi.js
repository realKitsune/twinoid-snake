// Port de browser/Draft.hx : le tournoi (« draft ») du jeu d'origine.
// Cadre natif 400x210 affiché x2, comme les autres écrans Browser.
//
// Quatre états, repris tels quels du source :
//   wait      avant 18h  — règles, récompenses, compte à rebours d'ouverture
//   subscribe 18h-20h    — idem + bouton « Jouer maintenant ! » à 500 jetons
//   draft     en cours   — on choisit une carte dans un pack qui tourne entre 6 joueurs
//   play      terminé    — tableau des scores, cartes de chacun au survol
//
// Le draft d'origine est une partie temps réel à 6 joueurs sur socket. Ici il n'y a
// qu'un compte réel : les 5 adversaires sont des bots, exactement comme la simulation
// `#if dev` du source (qui les nomme bumdum / Irvie / Warp / Deepnight / Yota / Hiko).
import { buildShell, requireLogin, api, setTokens } from '../site.js';
import { CARDS } from '../data.js';
import { initGfx, Gfx } from '../game/gfx.js';
import { loadFonts } from '../game/bitmapfont.js';
import { brighten, cssCol, getRainbow, mm } from '../game/engine.js';

const W = 400, H = 210;              // Cs.mcw / Cs.mch
const NAV_H = 72;                    // Nav.HEIGHT
const DESC_BAR = 11;                 // Browser.DESC_BAR
const HAND_Y = 0 + NAV_H + DESC_BAR + 26 - 19;   // getHandY() surchargé par Draft (-19)
const CW = 43, CH = 62;              // Card.WIDTH / HEIGHT
const SLOT_W = 60, SLOT_H = 43, SLOT_EC = 6;     // Draft.SLOT_WIDTH / SLOT_HEIGHT
const PLAYER_MAX = 6;                // Data.DRAFT_PLAYER_MAX
const FPS = 40;                      // le jeu tourne à 40 images/s (25 ms)

// Lang.hx
const L = {
  PRIZES: 'Récompenses',
  POS: ['1er', '2ème', '3ème'],
  I_SUBSCRIBE: 'Jouer maintenant !',
  QUIT: 'quitter',
  LEFT_TIME: 'Temps restant',
  CHOOSE: 'Choisissez une carte !',
  SERVER_CONNECT: 'connexion au serveur...',
  WAITING_FOR_PLAYER: 'En attente du joueur : ',
  PLEASE_WAIT: 'veuillez patienter',
  WAITING_NEW_PLAYERS: 'Attente de %1 joueur(s) supplémentaire(s)',
  CARD_NOT_AVAILABLE: 'Cette carte ne peut plus être utilisée pour le tournoi.',
  DESC_CLOSE: "Chaque jour des tournois de %1 joueurs sont lancés entre %2 heures et "
    + "%3 heures.\n\nLe tournoi est actuellement <font color='#FFFFFF'>fermé</font>, "
    + 'prochain tournoi dans %4 ',
  DESC_OPEN: "Les inscriptions pour le tournoi sont ouvertes pendant %1.\n"
    + 'Il reste encore %2 place(s) libre(s) !',
  SUBSCRIBE_ERROR: ["Votre inscription n'est pas acceptée!", "Vous n'avez pas assez de jetons.",
    'Plus de place libre pour ce tournoi.'],
  RULES: "<font color='#FFFFFF'>Règles du tournoi</font> : Chaque joueur reçoit "
    + "<font color='#FF0088'>10 nouvelles cartes</font>, il en choisit "
    + "<font color='#FF0088'>une</font> puis fait passer le paquet à son voisin. "
    + "On répète l'opération jusqu'à épuisement des cartes. Chacun joue ensuite autant "
    + "de parties qu'il le peut avec les 10 cartes choisies, puis "
    + "<font color='#FF0088'>le plus haut score</font> emporte le tournoi.\n"
    + "Une partie de tournoi peut contenir entre <font color='#88DD00'>1</font> et "
    + "<font color='#88DD00'>6 pts</font> de mojo.\n"
    + 'Chacun repart avec ses 10 cartes et les 3 meilleurs reçoivent un prix.',
  TEASING: 'Les tournois sont disponibles tous les jours entre %1h et %2h --- '
    + 'Les 10 cartes séléctionnées dans un tournoi iront dans votre collection --- '
    + 'Dans un tournoi une partie peut être lancée avec seulement un point de mojo --- '
    + 'Visionnez les parties de votre tournoi dans la section classement --- ',
};
const rep = (s, ...a) => a.reduce((str, v, i) => str.split(`%${i + 1}`).join(v), s);

// Cs.formatTime : h:mm:ss, sans les heures quand il n'y en a pas
function formatTime(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
  const p = n => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`;
}

// ---------------------------------------------------------------- texte enrichi
// Les libellés du source portent des <font color> ; on les découpe en segments
// colorés puis on les répartit en lignes (multiline + wordWrap des TextField Flash).
function parseRich(html, base) {
  const runs = [];
  const re = /<font color='([^']+)'>(.*?)<\/font>/gs;
  let last = 0, m;
  while ((m = re.exec(html)) !== null) {
    if (m.index > last) runs.push({ t: html.slice(last, m.index), c: base });
    runs.push({ t: m[2], c: parseInt(m[1].slice(1), 16) });
    last = m.index + m[0].length;
  }
  if (last < html.length) runs.push({ t: html.slice(last), c: base });
  return runs;
}

function layoutRich(runs, width, font) {
  const lines = [[]];
  let w = 0;
  const push = (word, c) => {
    const ww = font.measure(word);
    if (w > 0 && w + ww > width) { lines.push([]); w = 0; }
    lines[lines.length - 1].push({ t: word, c });
    w += ww;
  };
  for (const r of runs) {
    for (const part of r.t.split('\n').entries()) {
      const [i, seg] = part;
      if (i > 0) { lines.push([]); w = 0; }
      // on garde les espaces avec le mot qui précède, comme le wordWrap Flash
      for (const word of seg.split(/(?<=\s)/)) if (word) push(word, r.c);
    }
  }
  return lines;
}

function drawRich(ctx, lines, x, y, font, align = -1) {
  const lh = font.height + 2;
  lines.forEach((line, i) => {
    const total = line.reduce((s, r) => s + font.measure(r.t), 0);
    let cx = align === 0 ? x - total / 2 : (align === 1 ? x - total : x);
    for (const r of line) {
      font.draw(ctx, r.t, cx + 2, y + i * lh + 2, r.c, -1);
      cx += font.measure(r.t);
    }
  });
  return lines.length * lh;
}

// ------------------------------------------------------------------- animations
const easeInOut = c => (c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2);
const easeIn = (c, p = 2) => Math.pow(c, p);

class Tween {
  // sin : amplitude d'un arc perpendiculaire au trajet (mt.fx.Tween.setSin)
  constructor(obj, tx, ty, dur = 500, ease = easeInOut, sin = 0, sleep = 0) {
    this.o = obj; this.sx = obj.x; this.sy = obj.y;
    this.tx = tx; this.ty = ty; this.dur = dur; this.ease = ease;
    this.sin = sin; this.sleep = sleep; this.t = 0; this.done = false;
  }
  update(dt) {
    if (this.sleep > 0) { this.sleep -= dt; return; }
    this.t = Math.min(this.t + dt, this.dur);
    const c = this.ease(this.t / this.dur);
    this.o.x = this.sx + (this.tx - this.sx) * c;
    this.o.y = this.sy + (this.ty - this.sy) * c;
    if (this.sin) {
      const dx = this.tx - this.sx, dy = this.ty - this.sy;
      const d = Math.hypot(dx, dy) || 1;
      const a = Math.sin(c * Math.PI) * this.sin;
      this.o.x += -dy / d * a;
      this.o.y += dx / d * a;
    }
    if (this.t >= this.dur) { this.done = true; if (this.onFinish) this.onFinish(); }
  }
}

// ============================================================================
async function main() {
  const content = buildShell('tournoi');
  const me = await requireLogin(content);
  const [draft0, , fonts] = await Promise.all([api('/draft'), initGfx(), loadFonts()]);

  content.innerHTML = `
    <div class="draft-wrap">
      <canvas id="draft" width="${W * 2}" height="${H * 2}"></canvas>
    </div>`;
  const cv = document.getElementById('draft');
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  let data = draft0;
  let slots = [];            // {id, x, y, data, tween}
  let hand = [];             // cartes du pack en main {idx, x, y, tween, sleep, dead}
  let flying = [];           // cartes qui passent au voisin (medium_card)
  let tweens = [];
  let central = null;        // {lines, y, align}
  let hint = '';
  let buttons = [];          // {label, note, x, y, w, h, action}
  let hover = null;          // carte de la main survolée
  let hoverBut = -1;
  let navCards = [];         // ce qu'affiche le catalogue du haut
  let busy = false;
  let scrollX = 0, scrollMod = 0;
  let now = Date.now();

  const cardImg = {};
  function getCardImg(idx) {
    if (!cardImg[idx]) {
      const i = new Image();
      i.src = `img/cards_full/card_${idx}.png`;
      cardImg[idx] = i;
    }
    return cardImg[idx];
  }

  const slotColor = id => getRainbow((0.5 + (id / PLAYER_MAX) * 0.8) % 1);

  // ---------------------------------------------------------------- placement
  function slotTrgPos(id, count) {
    const mx = Math.floor((W - (SLOT_W * count + SLOT_EC * (count - 1))) * 0.5);
    return { x: mx + (SLOT_W + SLOT_EC) * id, y: H - (SLOT_H + SLOT_EC) };
  }
  function slotCenter(id, inc) {
    const s = slots[((id + inc) % PLAYER_MAX + PLAYER_MAX) % PLAYER_MAX];
    return s ? { x: s.x + SLOT_W * 0.5, y: s.y + SLOT_H * 0.5 } : { x: W / 2, y: H / 2 };
  }
  // HandCard.moveToHand : l'écart se resserre quand la main dépasse la largeur
  function handPos(id, total) {
    let ec = 3;
    let ww = total * CW + (total - 1) * ec;
    if (ww > W) {
      ec -= Math.ceil((ww - W) / (total - 1));
      ww = total * CW + (total - 1) * ec;
    }
    const bx = (W - ww) * 0.5;
    return { x: bx + (id + 0.5) * (CW + ec), y: HAND_Y + CH * 0.5 };
  }

  // ------------------------------------------------------------------- écrans
  function setCentral(str, align = -1) {
    const runs = parseRich(String(str), 0xE0FFCC);
    central = { lines: layoutRich(runs, 200, fonts.nokia), align };
  }
  // addBut : le bouton se pose sous le texte central, qui change à chaque seconde —
  // sa hauteur est donc relue au moment du rendu plutôt que figée ici.
  function addBut(label, note, action) {
    const w = Math.round(fonts.nokia.measure(label) + 16);
    buttons.push({ label, note, x: Math.round(W * 0.5 - w / 2), y: 0, w, h: 14, action });
  }
  function layoutButtons() {
    const y = 100 + (central ? central.lines.length * (fonts.nokia.height + 2) : 0) + 8;
    for (const b of buttons) b.y = y;
  }
  const buttonsBusy = () => busy;

  function buildSlots(list, mode) {
    slots = [];
    list.forEach((p, i) => {
      const t = slotTrgPos(i, list.length);
      const s = { id: i, data: p, mode, x: t.x, y: t.y + 80, shade: 0 };
      slots.push(s);
      // arrivée par le bas (Draft.addSlot : tween depuis y+80)
      tweens.push(new Tween(s, t.x, t.y, 600, easeInOut, 0, i * 40));
    });
  }

  function rebuild() {
    buttons = [];
    central = null;
    hand = [];
    flying = [];
    tweens = [];
    navCards = [];
    scrollMod = 0;

    switch (data.step) {
      case 'wait':
        buildSlots([], 'sub');
        break;

      case 'subscribe':
        buildSlots(data.players || [], 'sub');
        addBut(L.I_SUBSCRIBE, String(data.cost), subscribe);
        break;

      case 'draft':
        buildSlots(data.players, 'draft');
        navCards = data.players[0].cardDetails.slice();
        dealPack(true);
        break;

      case 'play': {
        const sorted = data.players.slice().sort((a, b) => b.score - a.score);
        buildSlots(data.players.map(p => ({ ...p, pos: sorted.indexOf(p) + 1 })), 'score');
        navCards = data.players[0].cardDetails.slice();
        // DST_PLAY n'a pas de texte central dans Draft.hx : le message vit dans le
        // bandeau clair, au même endroit que « Choisissez une carte ! » pendant le
        // draft et que « les cartes de X » au survol d'un adversaire.
        break;
      }
    }
  }

  // le pack arrive depuis le voisin, carte par carte (MSG_PACK)
  function dealPack(first) {
    const from = slotCenter(0, -1);
    hand = data.pack.map((idx, i) => {
      const c = { idx, x: from.x, y: from.y, sleep: i * 3 * (1000 / FPS) };
      const p = handPos(i, data.pack.length);
      const tw = new Tween(c, p.x, p.y, 420, easeInOut, 0, c.sleep);
      tweens.push(tw);
      return c;
    });
    if (data.pack.length) setTitle(L.CHOOSE);
    majCentral();
  }

  // Draft.majCentralInstruction
  // Draft.setTitle : le source pousse l'instruction dans le titre de la page via
  // ExternalInterface.call("_title", ...), pas dans la bande d'indication.
  function setTitle(t) { document.title = t ? `Snake — ${t}` : 'Snake — Tournoi'; }

  function majCentral() {
    if (data.step !== 'draft') return;
    if (hand.length > 0 && !busy) { central = null; return; }
    setCentral(L.PLEASE_WAIT, 0);
    setTitle(L.PLEASE_WAIT);
  }

  // ------------------------------------------------------------------ actions
  async function subscribe() {
    buttons = [];
    setCentral(L.PLEASE_WAIT, 0);
    busy = true;
    try {
      const r = await api('/draft/subscribe', { method: 'POST', body: {} });
      if (r.error) {
        const err = L.SUBSCRIBE_ERROR;
        let str = `<font color='#FF4444'>${err[0]}</font>`;
        if (r.error === 'nomoney') str += `\n\n${err[1]}`;
        if (r.error === 'already_in') str += `\n\n${err[2]}`;
        setCentral(str);
        setTimeout(() => location.reload(), 4000);
        return;
      }
      setTokens(r.tokens);
      data = r.draft;
      rebuild();
    } finally { busy = false; }
  }

  async function pick(card) {
    if (busy || data.step !== 'draft') return;
    busy = true;
    hint = '';

    // la carte choisie file vers le catalogue, les autres vers le voisin
    const next = slotCenter(0, 1);
    for (const c of hand) {
      if (c === card) continue;
      c.dead = true;
      const tw = new Tween(c, next.x, next.y, 380, easeInOut);
      tw.onFinish = () => { c.gone = true; };
      tweens.push(tw);
    }
    navCards.push(card.idx);
    hand = [];
    animatePass();
    setCentral(L.PLEASE_WAIT, 0);

    try {
      const r = await api('/draft/pick', { method: 'POST', body: { card: card.idx } });
      if (r.error) { location.reload(); return; }
      data = r;
      slots.forEach((s, i) => { if (data.players[i]) s.data = data.players[i]; });
      if (data.step === 'play') { rebuild(); return; }
      navCards = data.players[0].cardDetails.slice();
      dealPack(false);
    } finally { busy = false; }
  }

  // MSG_PASS : des dos de carte glissent de chaque joueur vers son voisin
  function animatePass() {
    for (let i = 0; i < slots.length; i++) {
      const from = slotCenter(i, 0);
      const to = slotCenter(i, 1);
      const n = Math.max(1, Math.min(6, slots[i].data.cards ? 9 - slots[i].data.cards : 9));
      for (let k = 0; k < n; k++) {
        const c = { x: from.x, y: from.y };
        const tw = new Tween(c, to.x, to.y, 500, easeInOut, 10, (n - k) * 5 * (1000 / FPS));
        tw.onFinish = () => { c.gone = true; };
        tweens.push(tw);
        flying.push(c);
      }
    }
  }

  // ------------------------------------------------------------------ rendu
  // Browser.initBg : bg = décor plein cadre, browserFront[0] = bordure du haut,
  // browserFront[1] = feuillage du bas, posé à y = Nav.HEIGHT.
  function drawBgLayer(which) {
    if (which === 'bg') {
      const f = Gfx.browser.get(0);
      if (f) ctx.drawImage(f.img, f.sx, f.sy, W, H, 0, 0, W, H);
      return;
    }
    const i = which === 'front1' ? 0 : 1;
    const f = Gfx.browserFront.get(i);
    if (!f) return;
    const h = i === 0 ? NAV_H : H - NAV_H;
    ctx.drawImage(f.img, f.sx, f.sy, W, h, 0, i === 0 ? 0 : NAV_H, W, h);
  }

  // Le bandeau défilant n'appartient qu'aux écrans de règles : Draft.hx n'appelle
  // initScroller() que depuis displayDraftRules(), utilisé par DST_WAIT et
  // DST_SUBSCRIBE seulement, et il y fixe scroll.y = 71+6. Pendant le draft et
  // après, l'écran n'a que le catalogue et le chrono.
  // Le décor (browser.png) est vert clair de y=72 à y=94. On y superpose une bande
  // d'indication plus sombre sur les 11px hauts (Nav.HEIGHT..+DESC_BAR) : elle porte
  // le chrono, et le message de survol quand il y en a un. Le bandeau défilant occupe
  // les 11px bas, restés vert clair.
  const SCROLLER_Y = NAV_H + DESC_BAR;
  function drawScroller() {
    const txt = rep(L.TEASING, String(data.open), String(data.close));
    if (!scrollMod) scrollMod = Math.round(fonts.nokia.measure(txt) + 3);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, SCROLLER_Y, W, DESC_BAR);
    ctx.clip();
    for (let i = 0; i < 3; i++) {
      fonts.nokia.draw(ctx, txt, Math.round(scrollX + scrollMod * i) + 2,
        SCROLLER_Y + 2, 0xFFFFFF, -1);
    }
    ctx.restore();
  }

  function drawRules() {
    const runs = parseRich(L.RULES, 0x888888);
    const lines = layoutRich(runs, W - 32, fonts.nokia);
    drawRich(ctx, lines, 16, 7, fonts.nokia);
  }

  // Draft.displayPrizes : 4 bandes rouges qui s'assombrissent, ombre portée
  function drawPrizes() {
    const ox = 10, oy = 88 + 10 + 6, ww = 70;
    ctx.save();
    // DropShadowFilter(2, 225°, noir, 0.25)
    ctx.translate(Math.round(2 * Math.cos(225 * Math.PI / 180)),
      Math.round(2 * Math.sin(225 * Math.PI / 180)));
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = '#000';
    ctx.fillRect(ox, oy, ww, 48);
    ctx.restore();

    let red = 0xFE7878, y = 0;
    for (let i = 0; i < 4; i++) {
      red = brighten(red, -20);
      ctx.fillStyle = cssCol(red);
      ctx.fillRect(ox, oy + y, ww, 12);
      y += 12;
    }
    y = 0;
    for (let i = 0; i < 4; i++) {
      if (i === 0) {
        fonts.nokia.draw(ctx, L.PRIZES, ox + 1 + 2, oy + y + 2, 0xFFFFFF, -1);
      } else {
        fonts.nokia.draw(ctx, `${L.POS[i - 1]}>`, ox + 1 + 2, oy + y + 2, 0xFFFFFF, -1);
        const amount = String(data.prizes[i - 1]);
        fonts.nokia.draw(ctx, amount, ox + 1 + ww - 12 + 2, oy + y + 2, 0xFFFFFF, 1);
        const tk = Gfx.main.get(0, 'icon_token');
        if (tk) ctx.drawImage(tk.img, tk.sx, tk.sy, 9, 9, ox + 1 + ww - 11, oy + y + 2, 9, 9);
      }
      y += 12;
    }
  }

  function drawTimer() {
    const left = data.timeLimit - now;
    const txt = `${L.LEFT_TIME} ${formatTime(left)}`;
    fonts.nokia.draw(ctx, txt, W - 2, NAV_H + 1 + 2, Gfx.col('green_0'), 1);
  }

  // Draft.newPlayerSlot
  function drawSlot(s) {
    const color = slotColor(s.id);
    const x = Math.round(s.x), y = Math.round(s.y);
    const th = s.mode === 'score' ? 20 : 10;
    const avs = SLOT_H - th;

    // lueur blanche autour du bloc (Filt.glow(base, 2, 40, blanc))
    ctx.save();
    ctx.shadowColor = 'rgba(255,255,255,0.75)';
    ctx.shadowBlur = 4;
    ctx.fillStyle = cssCol(color);
    ctx.fillRect(x, y, SLOT_W, SLOT_H);
    ctx.restore();

    ctx.fillStyle = cssCol(brighten(color, -80));
    ctx.fillRect(x, y, SLOT_W, 10);

    if (s.mode === 'score') {
      ctx.fillStyle = cssCol(brighten(color, -40));
      ctx.fillRect(x, y + 10, SLOT_W, 10);
      fonts.nokia.draw(ctx, `${s.data.pos}> `, x + 2, y + 8 + 2, 0xFFFFFF, -1);
      const pw = fonts.nokia.measure(`${s.data.pos}> `);
      fonts.nokia.draw(ctx, String(s.data.score), x + pw + 2, y + 8 + 2,
        brighten(color, 80), -1);
    }

    // nom
    fonts.nokia.draw(ctx, s.data.name, x + 2, y - 2 + 2, brighten(color, 140), -1);

    // avatar : pas d'avatar externe dans ce portage, on garde le carré teinté
    // avec l'initiale, à la place de l'image muxxu d'origine
    ctx.fillStyle = cssCol(brighten(color, -55));
    ctx.fillRect(x, y + th, avs, avs);
    fonts.upheavel.draw(ctx, (s.data.name || '?')[0].toUpperCase(),
      x + avs * 0.5, y + th + avs * 0.5 - 10 + 2, brighten(color, 120), 0);

    // voile de chrono (McSquare) : balayage radial qui recouvre l'avatar
    if (s.shade > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y + th, avs, avs);
      ctx.clip();
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = cssCol(brighten(color, -40));
      ctx.beginPath();
      const cx = x + avs / 2, cy = y + th + avs / 2;
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, avs, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * mm(0, s.shade, 1));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // compteurs : cartes / packs / rang (icon_draft), rang seul en mode score
    const frames = s.mode === 'score' ? [0, 2] : [0, 1, 2];
    const vals = s.mode === 'score'
      ? [s.data.cards, Math.round(s.data.rank * 0.1 * 10) / 10]
      : [s.data.cards, s.data.packs, Math.round(s.data.rank * 0.1 * 10) / 10];
    for (let i = 0; i < frames.length; i++) {
      const ic = Gfx.main.get(frames[i], 'icon_draft');
      const iy = y + th + 1 + i * 11;
      if (ic) ctx.drawImage(ic.img, ic.sx, ic.sy, 9, 9, x + avs + 1, iy, 9, 9);
      const str = String(vals[i]).slice(0, 3);
      const ma = 6;
      const fw = Math.floor((SLOT_W - (avs + ma)) * 0.5);
      const fx = avs + ma + fw - Math.floor(fonts.nokia.measure(str) * 0.5);
      fonts.nokia.draw(ctx, str, x + fx + 2, iy - 2 + 2, 0xFFFFFF, -1);
    }
  }

  function drawNav() {
    if (!navCards.length) return;
    const ec = 3;
    let cw = CW, ch = CH;
    let ww = navCards.length * cw + (navCards.length - 1) * ec;
    if (ww > W - 8) {                       // le catalogue se resserre comme la main
      const sc = (W - 8) / ww;
      cw = Math.round(cw * sc); ch = Math.round(ch * sc);
      ww = navCards.length * cw + (navCards.length - 1) * ec;
    }
    const bx = Math.round((W - ww) * 0.5);
    const by = Math.round((NAV_H - ch) * 0.5);
    navCards.forEach((idx, i) => {
      const im = getCardImg(idx);
      if (im.complete) ctx.drawImage(im, bx + i * (cw + ec), by, cw, ch);
    });
  }

  function drawHand() {
    for (const c of hand.concat(flying.length ? [] : [])) {
      if (c.gone || c.sleep > 0) continue;
      const im = getCardImg(c.idx);
      const x = Math.round(c.x - CW / 2), y = Math.round(c.y - CH / 2);
      if (hover === c) {
        ctx.save();
        ctx.shadowColor = 'rgba(170,255,0,0.9)';
        ctx.shadowBlur = 6;
      }
      if (im.complete) ctx.drawImage(im, x, y, CW, CH);
      if (hover === c) ctx.restore();
    }
  }

  function drawFlying() {
    const mc = Gfx.main.get(0, 'medium_card');
    if (!mc) return;
    for (const c of flying) {
      if (c.gone) continue;
      ctx.drawImage(mc.img, mc.sx, mc.sy, 22, 32,
        Math.round(c.x - 11), Math.round(c.y - 16), 22, 32);
    }
  }

  function drawCentral() {
    if (!central) return;
    const x = central.align === 0 ? W * 0.5 : 100;
    // DropShadowFilter(1, 90°, green_2)
    ctx.save();
    ctx.translate(0, 1);
    drawRich(ctx, central.lines.map(l => l.map(r => ({ ...r, c: Gfx.col('green_2') }))),
      x, 100, fonts.nokia, central.align);
    ctx.restore();
    drawRich(ctx, central.lines, x, 100, fonts.nokia, central.align);
  }

  function drawButtons() {
    buttons.forEach((b, i) => {
      const down = hoverBut === i;
      const by = b.y + (down ? 1 : 0);
      ctx.fillStyle = cssCol(Gfx.col('green_2'));
      ctx.fillRect(b.x, by, b.w, b.h);
      if (!down) {
        ctx.fillStyle = cssCol(brighten(Gfx.col('green_2'), -50));
        ctx.fillRect(b.x, by + b.h, b.w, 1);
      }
      fonts.nokia.draw(ctx, b.label, b.x + b.w * 0.5, by + 2 + 2, 0xFFFFFF, 0);
      if (b.note) {   // But.addNote : le prix, avec le jeton
        const nx = b.x + b.w + 6;
        fonts.nokia.draw(ctx, b.note, nx + 2, by + 2 + 2, Gfx.col('or_1'), -1);
        const tk = Gfx.main.get(0, 'icon_token');
        if (tk) {
          ctx.drawImage(tk.img, tk.sx, tk.sy, 9, 9,
            nx + fonts.nokia.measure(b.note) + 3, by + 2, 9, 9);
        }
      }
    });
  }

  // La bande existe en permanence ; elle porte le bandeau défilant, qu'un message
  // ponctuel (survol d'un adversaire) vient recouvrir le temps du survol.
  function drawBand() {
    ctx.fillStyle = cssCol(brighten(Gfx.col('green_0'), -40));
    ctx.fillRect(0, NAV_H, W, DESC_BAR);
    if (hint) fonts.nokia.draw(ctx, hint, W * 0.5, NAV_H + 1 + 2, 0xFFFFFF, 0);
    else if (data.step === 'draft' || data.step === 'play') drawTimer();
    drawScroller();
  }

  // ------------------------------------------------------------- boucle
  let last = performance.now();
  function frame(t) {
    const dt = Math.min(100, t - last);
    last = t;
    now = Date.now();

    for (const tw of tweens) tw.update(dt);
    tweens = tweens.filter(tw => !tw.done);
    for (const c of hand) if (c.sleep > 0) c.sleep -= dt;
    flying = flying.filter(c => !c.gone);

    // chrono de pick : le voile monte sur l'avatar du joueur qui doit choisir
    if (data.step === 'draft' && data.pickLimit) {
      const total = 8000 * Math.max(1, data.pack.length);
      const c = 1 - (data.pickLimit - now) / total;
      for (const s of slots) s.shade = s.data.packs > 0 ? mm(0, c, 1) : 0;
    }

    // Draft.updateDraft : les écrans d'attente réaffichent leur compte à rebours
    if (!busy) {
      const left = data.timeLimit - now;
      if (data.step === 'wait') {
        if (data.closed) {
          // tournoi suspendu côté serveur : pas de compte à rebours
          setCentral("Les tournois sont <font color='#FFFFFF'>suspendus</font> pour le moment.\n\n"
            + 'Les inscriptions rouvriront plus tard, surveille cette page !');
        } else {
          setCentral(rep(L.DESC_CLOSE, String(data.playerMax), String(data.open),
            String(data.close), formatTime(left)));
        }
      } else if (data.step === 'subscribe' && !buttonsBusy()) {
        setCentral(rep(L.DESC_OPEN, formatTime(left),
          String(data.playerMax - (data.players ? data.players.length : 0))));
      }
    }

    scrollX -= dt * 0.03 * FPS / 40 * 1.2;
    if (scrollMod && scrollX <= -scrollMod) scrollX += scrollMod;

    ctx.setTransform(2, 0, 0, 2, 0, 0);
    // Browser.initBg : décor de fond (DP_BG), feuillage du bas sous les cartes
    // (bgf2, DP_FG) et bordure du haut par-dessus (bgf, DP_INTER).
    drawBgLayer('bg');

    if (data.step === 'wait' || data.step === 'subscribe') {
      drawRules();
      drawBand();
      drawPrizes();
      drawCentral();
      layoutButtons();
      drawButtons();
    } else {
      drawNav();
      drawBand();
      drawBgLayer('front2');
      drawFlying();
      drawHand();
      drawCentral();
    }
    for (const s of slots) drawSlot(s);
    if (data.step !== 'wait' && data.step !== 'subscribe') drawBgLayer('front1');

    requestAnimationFrame(frame);
  }

  // ------------------------------------------------------------- interactions
  function mousePos(e) {
    const r = cv.getBoundingClientRect();
    return { x: (e.clientX - r.left) / (r.width / W), y: (e.clientY - r.top) / (r.height / H) };
  }
  cv.addEventListener('mousemove', e => {
    const p = mousePos(e);
    hover = null;
    for (let i = hand.length - 1; i >= 0; i--) {
      const c = hand[i];
      if (c.gone || c.sleep > 0) continue;
      if (Math.abs(p.x - c.x) < CW / 2 && Math.abs(p.y - c.y) < CH / 2) { hover = c; break; }
    }
    hoverBut = buttons.findIndex(b => p.x >= b.x && p.x < b.x + b.w && p.y >= b.y && p.y < b.y + b.h);
    // survol d'un adversaire : son deck s'affiche dans le catalogue
    if (data.step === 'play') {
      const s = slots.find(s2 => p.x >= s2.x && p.x < s2.x + SLOT_W
        && p.y >= s2.y && p.y < s2.y + SLOT_H);
      if (s) {
        hint = `les cartes de ${s.data.name}`;
        navCards = s.data.cardDetails.slice();
      } else {
        hint = '';
        navCards = data.players[0].cardDetails.slice();
      }
    }
    cv.style.cursor = (hover || hoverBut >= 0) ? 'pointer' : 'default';
  });
  cv.addEventListener('click', () => {
    if (hoverBut >= 0) { buttons[hoverBut].action(); return; }
    if (hover) pick(hover);
  });

  rebuild();
  requestAnimationFrame(frame);
}

main().catch(e => console.error(e));
