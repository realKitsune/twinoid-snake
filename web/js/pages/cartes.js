// Port du client "collection" (Collection.hx + mod/CardDisplay.hx) : cadre 400x208
// affiché x2, menu latéral de 4 sections en 52x52, et grille de cartes 7x3 par page.
// La pagination se fait en approchant le curseur des bords (un triangle apparaît).
import { buildShell, requireLogin, api, setTokens } from '../site.js';
import { t } from '../tidbar.js';
import { CARDS, CARDS_DIR } from '../data.js';
import { initGfx, Gfx } from '../game/gfx.js';
import { loadFonts } from '../game/bitmapfont.js';
import { brighten, cssCol } from '../game/engine.js';

const W = 400, H = 208;              // Collection.WIDTH / HEIGHT
const SIDE = 52;                     // ButSec.SIDE
const MCW = W - SIDE, MCH = H;       // zone module (Module)
const BH = 12, EC = 3;               // barre du bas / écart entre cartes
const CW = 43, CH = 62;              // GfxCard
const BODY_H = MCH - BH;
const XMAX = Math.floor((MCW + EC) / (CW + EC));
const YMAX = Math.floor((BODY_H + EC) / (CH + EC));
const MX = Math.floor((MCW - (XMAX * CW + (XMAX - 1) * EC)) * 0.5);
const MY = Math.floor((BODY_H - (YMAX * CH + (YMAX - 1) * EC)) * 0.5);
const PER_PAGE = XMAX * YMAX;
const MARGIN_SCROLL = 100;           // CardDisplay.MARGIN_SCROLL
const SECTIONS = [t('Collection'), t('Boutique'), t('Tombola'), t('Bazar')];
const ICONS = [[0, 43, 36], [44, 32, 36], [88, 44, 22], [132, 39, 30]];  // x, w, h dans l'atlas
const FREQ_ORDER = { C: 0, U: 1, R: 2 };
// Boutique (mod/Market.hx)
const DESC_Y = 90, DESC_H = 80;
// Tombola (mod/Lottery.hx)
const LOT_BY = 42, LOT_BH = 80, LOT_FH = 12;
const LOTTERY_DESC = t('Tous les soirs à minuit, la carte du jour est tirée au sort entre tous les participants de la loterie.');
const LOTTERY_STATS = [t('Vous possédez :'), t('Tickets vendus :'), t('Chance de gain :')];
// Bazar (mod/Bazar.hx) — répliques de Lang.hx ; %1 nom de la carte, %2 prix,
// %3 rareté, %4/%5 autres noms de cartes
const BAZ_DIALOG_Y = 98, BAZ_DIALOG_H = 88, BAZ_WAIT = 2500;
const BUBBLE_IN = 250;   // mt.fx.Spawn(bub, 0.1) : 10 images à 40 fps
const BAZAR_CHOICES = [t('Je la garde'), t('Plus cher'), t("D'accord")];
const FREQ_FR = [t('commune'), t('normale'), t('rare')];
const BAZAR = {
  OFFER: [
    t("Je suis interessé par ta carte %1... Je t'en donne %2 jetons. Qu'est ce que tu en dis ?"),
    t("Il me faut absolument ta carte %1, C'est une carte %3, donc je t'en donne %2 jetons !"),
    t('Je te donne %2 jetons contre ta carte %1. Ca te va ?'),
    t('Je peux te donner %2 jetons en échange de ta carte %1. Ca marche ?'),
    t("J'ai une super combo à tester avec %4 et %5 il me manque juste %1, tu me l'échanges pour %2 jetons ?"),
    t('Waaah tu as %1 !! Si tu veux je te donne %2 jetons en échange, ok ?'),
    t("Mouef... Bon à part %1, je ne vois rien qui m'intéresse... Je te la prend contre %2 jetons ?"),
  ],
  RAISE: [
    t('Arch ! Bon %2 jetons, mais c\'est mon dernier mot !'),
    t('T\'es dur en affaire toi ! Va pour %2 jetons !'),
    t('Quoi ? Mais c\'est juste une carte %3 ! Tsss.. Bon ok pour %2 jetons alors...'),
  ],
  STAY: [
    t("Non y'a pas moyen ! C'est %2 jetons à prendre ou à laisser !"),
    t('%2 jetons pour cette carte, tu trouveras pas mieux, alors je touche pas à mon prix.'),
    t('Non non non, je te rends déjà service en te débarassant de %1 donc c\'est %2 ou rien du tout !'),
    t("J'arriverai à trouver une carte %1 pour %2 jetons ailleurs tu sais... "),
    t('Je monterai jamais au dessus de %2 jetons pour une %3'),
    t("Bah j'aimerais bien mais j'ai que %2 jetons sur moi..."),
  ],
  NEXT: [
    t('Tu m\'as pris pour un pigeon ? Laisse tomber pour cette carte...'),
    t("Bon je crois qu'on y arrivera pas pour cette carte..."),
    t('Je paierai pas plus pour %1, donc passons à la suite !'),
    t('Bon je crois que je vais plutot garder mes sous pour une autre carte...'),
    t('Tant pis, voyons voir la suite...'),
  ],
  GIVE_UP: [
    t('Pas grave !'), t('Dommage.'), t('Bon si tu en as besoin...'),
    t('Bon pas grave, je sais ou je peux en trouver une.'),
    t('Comme tu veux !'), t("C'est toi qui vois !"),
    t("Argh, j'arriverai jamais à en trouver une..."),
  ],
  QUIT: [
    t("Bon y'a pas moyen de faire affaire avec toi, je décolle !"),
    t('Ok je pense que je peux trouver un vendeur moins radin.'),
    t("J'ai pas assez de tokens, désolé..."),
    t("Je crois qu'on m'appelle, à plus !"),
    t('Bon je reviendrai demain, voir si t\'es plus sympa'),
    t("Je passe sous un 'crr' tunnel, j'crchh' à la prochaine 'cccrrrhh'"),
  ],
  FINISH: [
    t("Il y a plus rien qui m'intéresse pour l'instant..."),
    t("Bon à part ça, il n'y a pas de cartes qui m'intéressent dans ta collection"),
  ],
  DEAL: [
    t('Chouette !! je la cherchais depuis 3 jours !'), 'Merci !', 'Cool !',
    t('Merci beaucoup !'), t("C'est un plaisir de faire des affaires avec toi !"),
  ],
};
const BAZAR_END = t("Mephistouf est parti ! Si il est de bonne humeur, il reviendra probablement demain pour t'acheter de nouvelles cartes.");
const SHOP_ITEMS = [t('Carte supplémentaire'), t('Lot de 10x cartes'), t('Ticket de loterie')];
const SHOP_DESC = [
  t('La carte est tirée au hasard:\n- carte commune : 60%\n- carte normale : 30%\n- carte rare : 10%'),
  t('Lot de 10 cartes tirées au hasard :\n- 6x cartes communes\n- 3x cartes normales\n- 1x carte rare'),
  t('Un ticket de loterie pour la carte du jour !\nTirage ce soir à minuit...'),
];

const img = (src) => new Promise((res, rej) => {
  const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src;
});

async function main() {
  const content = buildShell('cartes');
  await requireLogin(content);
  const [data0, , fonts, secBg, icons, arrow, token, perso0, cardBack] = await Promise.all([
    api('/collection'), initGfx(), loadFonts(),
    img('img/ui_col_section_bg.png'), img('img/ui_col_icons.png'), img('img/ui_col_arrow.png'),
    img('img/ui_token.png'), img('img/ui_col_perso0.png'), img('img/ui_card_back.png'),
  ]);
  const [perso1, perso2, ticketIcon] = await Promise.all([
    img('img/ui_col_perso1.png'), img('img/ui_col_perso2.png'), img('img/ui_col_ticket.png'),
  ]);
  let data = data0;

  content.innerHTML = `
    <div class="collection-wrap">
      <canvas id="col" width="${W * 2}" height="${H * 2}"></canvas>
      <div id="col-panel"></div>
      <div id="col-tip" class="col-tip" hidden></div>
    </div>`;
  const canvas = document.getElementById('col');
  const panel = document.getElementById('col-panel');
  const tip = document.getElementById('col-tip');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  let section = 0, page = 0, mouse = null;
  let flash = null;        // flash blanc joué au changement de section
  let hoverBuy = -1;       // bouton « acheter » survolé (effet enfoncé)
  let scrollAnim = null;   // défilement en cours entre deux pages
  // séquence d'achat (mod/Market.hx) : chargement -> révélation -> attente du clic -> les
  // cartes rejoignent l'icône Collection
  let shopPhase = 'shop';  // 'loading' | 'reveal' | 'wait' | 'eat'
  let bought = [];         // cartes obtenues, avec leur position et leur coef de retournement
  let shopT0 = 0;          // origine de temps de la phase en cours
  let shopHover = -1;      // carte survolée pendant l'attente (affiche sa description)
  let shopErr = '';

  function startFlash(id) {
    flash = { id, coef: 1 };
    const step = () => {
      if (!flash) return;
      flash.coef -= 0.07;                     // mt.fx.Flash(icon, 0.07)
      if (flash.coef <= 0) flash = null;
      render();
      if (flash) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ---- collection : une entrée par carte du jeu, avec le nombre possédé
  function buildList() {
    const owned = {};
    data.cards.forEach(c => { owned[c.idx] = (owned[c.idx] || 0) + 1; });
    return CARDS.filter(c => c.released)
      .map(c => ({ idx: c.idx, num: owned[c.idx] || 0, card: c }))
      .sort((a, b) => (FREQ_ORDER[a.card.freq] * 400 + a.idx) - (FREQ_ORDER[b.card.freq] * 400 + b.idx));
  }
  let list = buildList();
  const pageCount = () => Math.ceil(list.length / PER_PAGE);

  // silhouette blanche dilatée : rend le `Filt.glow(icon, 4, 400, 0xFFFFFF)` de
  // ButSec.light(), qui entoure l'icône de la section active d'un liseré blanc franc
  const outlineCache = new Map();
  function iconOutline(i) {
    if (outlineCache.has(i)) return outlineCache.get(i);
    const [ix, iw, ih] = ICONS[i];
    const R = 2;
    const c = document.createElement('canvas');
    c.width = iw + R * 2; c.height = ih + R * 2;
    const cx = c.getContext('2d');
    cx.imageSmoothingEnabled = false;
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        if (dx * dx + dy * dy > R * R) continue;
        cx.drawImage(icons, ix, 0, iw, ih, R + dx, R + dy, iw, ih);
      }
    }
    cx.globalCompositeOperation = 'source-in';
    cx.fillStyle = '#fff';
    cx.fillRect(0, 0, c.width, c.height);
    outlineCache.set(i, c);
    return c;
  }

  function drawSideMenu() {
    for (let i = 0; i < 4; i++) {
      const y = i * SIDE;
      ctx.drawImage(secBg, 0, y);
      const [ix, iw, ih] = ICONS[i];
      const dx = Math.round(SIDE * 0.5 - iw / 2);
      const dy = Math.round(y + SIDE * 0.5 + 3 - ih / 2);
      const on = i === section;
      if (on) {
        const o = iconOutline(i);
        ctx.drawImage(o, dx - 2, dy - 2);
      }
      ctx.drawImage(icons, ix, 0, iw, ih, dx, dy, iw, ih);
      // flash blanc au clic (mt.fx.Flash sur l'icône puis sur le fond)
      if (flash && flash.id === i && flash.coef > 0) {
        ctx.save();
        ctx.globalAlpha = flash.coef;
        ctx.globalCompositeOperation = 'lighter';
        ctx.drawImage(icons, ix, 0, iw, ih, dx, dy, iw, ih);
        ctx.fillStyle = `rgba(255,255,255,${flash.coef * 0.5})`;
        ctx.fillRect(0, y, SIDE, SIDE);
        ctx.restore();
      }
      fonts.nokia.draw(ctx, SECTIONS[i], SIDE * 0.5, y - 1 + 2,
        on ? 0xFFFFFF : Gfx.col('green_0'), 0);
    }
  }

  // une page de cartes, décalée horizontalement (pour l'animation de défilement)
  function drawCardPage(pid, offset) {
    const start = pid * PER_PAGE;
    for (let y = 0; y < YMAX; y++) {
      for (let x = 0; x < XMAX; x++) {
        const o = list[start + y * XMAX + x];
        if (!o) break;
        const cx = Math.round(MX + x * (CW + EC) + offset);
        const cy = Math.round(MY + y * (CH + EC));
        ctx.globalAlpha = o.num === 0 ? 0.25 : 1;
        const im = cardImages[o.idx];
        if (im) ctx.drawImage(im, cx, cy, CW, CH);
        ctx.globalAlpha = 1;
        if (o.num > 1) {
          // compteur d'exemplaires (GfxCard.displayCopies)
          fonts.nokia.draw(ctx, `x${o.num}`, cx + 31, cy + 41 + 2, 0xFFFFFF, 0);
        }
      }
    }
  }

  function drawCollection() {
    ctx.save();
    ctx.translate(SIDE, 0);
    ctx.fillStyle = cssCol(Gfx.col('green_0'));
    ctx.fillRect(0, 0, MCW, BODY_H);
    ctx.fillStyle = cssCol(Gfx.col('green_1'));
    ctx.fillRect(0, BODY_H, MCW, BH);

    // les pages défilent derrière un masque (CardDisplay.pageMask)
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, MCW, BODY_H);
    ctx.clip();
    if (scrollAnim) {
      const c = scrollAnim.coef;
      drawCardPage(scrollAnim.from, -MCW * scrollAnim.inc * c);
      drawCardPage(scrollAnim.to, MCW * scrollAnim.inc * (1 - c));
    } else {
      drawCardPage(page, 0);
    }
    ctx.restore();

    // barre d'information
    const col = brighten(Gfx.col('green_0'), 50);
    fonts.nokia.draw(ctx, t('page : %1/%2', page + 1, pageCount()), 1 + 2, BODY_H - 1 + 2, col, -1);
    const tot = list.filter(o => o.num > 0).length;
    const pct = Math.floor(tot / list.length * 100);
    const right = t('cartes : %1  complétion : %2%', tot, pct);
    fonts.nokia.draw(ctx, right, MCW - 2, BODY_H - 1 + 2, col, 1);
    ctx.restore();
  }

  // défilement horizontal d'une page à l'autre (CardDisplay.scroll) :
  // SCROLL_SPEED = 0.025 par image à 40 fps, soit 1 s, avec une courbe d'entrée/sortie.
  const SCROLL_MS = 1000;
  function startScroll(inc) {
    if (scrollAnim) return;                       // (mouseEnabled = false pendant le défilement)
    const next = page + inc;
    if (next < 0 || next >= pageCount()) return;
    const from = page;
    showTip(null);
    page = next;                                  // la barre affiche tout de suite la nouvelle page
    scrollAnim = { from, to: next, inc, coef: 0 };
    const t0 = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - t0) / SCROLL_MS);
      scrollAnim.coef = 0.5 - Math.cos(t * Math.PI) * 0.5;   // mt.fx.Tween.curveInOut
      render();
      if (t < 1) requestAnimationFrame(step);
      else { scrollAnim = null; render(); }
    };
    requestAnimationFrame(step);
  }

  // sens de pagination près des bords, 0 si la page visée n'existe pas (pas de
  // triangle gauche en page 1 ni droit sur la dernière)
  function scrollDir(mx) {
    if (mx > 0 && mx < MARGIN_SCROLL) return page > 0 ? -1 : 0;
    if (mx > MCW - MARGIN_SCROLL) return page < pageCount() - 1 ? 1 : 0;
    return 0;
  }
  // triangle de pagination, affiché près des bords (CardDisplay.update)
  function drawArrow() {
    if (!mouse) return;
    const mx = mouse.x - SIDE;
    if (mx < 0) return;
    const dir = scrollDir(mx);
    if (!dir) return;
    ctx.save();
    ctx.translate(mouse.x, mouse.y);
    ctx.scale(dir, 1);
    ctx.drawImage(arrow, -6, -6);
    ctx.restore();
  }

  // ---- Boutique (mod/Market.hx) : bandeaux, 3 offres, boutons, Serpentin
  const buyButtons = [];   // zones cliquables, en coordonnées natives
  function drawShop() {
    buyButtons.length = 0;
    ctx.save();
    ctx.translate(SIDE, 0);
    const dark = brighten(Gfx.col('green_0'), -10);
    ctx.fillStyle = cssCol(Gfx.col('green_0'));
    ctx.fillRect(0, 0, MCW, MCH);
    ctx.fillStyle = cssCol(dark);
    ctx.fillRect(0, 0, MCW, 24);
    ctx.fillRect(0, DESC_Y, MCW, DESC_H);

    // Serpentin, ancré en bas à droite
    ctx.drawImage(perso0, MCW - perso0.width, MCH - perso0.height);

    fonts.upheavel.draw(ctx, t('La boutique de Serpentin'), MCW * 0.5, 0 + 2,
      brighten(Gfx.col('green_0'), 50), 0);

    const prices = [data.priceCard, data.pricePack, data.priceTicket];
    for (let id = 0; id < 3; id++) {
      const y = 30 + id * 20;
      fonts.nokia.draw(ctx, SHOP_ITEMS[id], 40 + 2, y + 2, 0xFFFFFF, -1);
      const price = String(prices[id]);
      const px = 40 + 130;
      fonts.nokia.draw(ctx, price, px + 2, y + 2, 0xFFFFFF, -1);
      ctx.save();
      ctx.globalAlpha = 0.8;
      ctx.drawImage(token, px + fonts.nokia.measure(price) + 6, y + 6 - 4);
      ctx.restore();
      // bouton « acheter » : fond green_1, ombre green_2 dessous, contenu abaissé au survol
      const label = t('acheter');
      const ww = Math.round(fonts.nokia.measure(label) + 3 + 8 + 12);
      const hh = 12;
      const bx = Math.round(px + 70 - ww * 0.5);
      const down = hoverBuy === id;
      const by = y + (down ? 1 : 0);
      ctx.fillStyle = cssCol(Gfx.col('green_1'));
      ctx.fillRect(bx, by, ww, hh);
      if (!down) {
        ctx.fillStyle = cssCol(Gfx.col('green_2'));
        ctx.fillRect(bx, by + hh, ww, 1);
      }
      // icône ancrée au centre (But.hx : icon.x = mx+4, icon.y = 6), donc coin en -4
      const ip = Gfx.main.get(0, 'icon_play');
      ctx.drawImage(ip.img, ip.sx, ip.sy, 8, 8, bx + 6, by + 2, 8, 8);
      fonts.nokia.draw(ctx, label, bx + 14 + 2, by - 1 + 2, 0xFFFFFF, -1);
      buyButtons.push({ id, x: SIDE + bx, y: by, w: ww, h: hh });
    }

    // description de l'offre survolée
    if (hoverBuy >= 0) {
      const lines = SHOP_DESC[hoverBuy].split('\n');
      const lh = fonts.nokia.height + 2;
      const top = DESC_Y + Math.round((DESC_H - lines.length * lh) * 0.5);
      lines.forEach((ln, i) => {
        fonts.nokia.draw(ctx, ln, MCW * 0.5 - 50, top + i * lh, brighten(Gfx.col('green_0'), 50), 0);
      });
    }
    ctx.restore();
  }

  // écran d'attente pendant la requête (Market.displayLoading)
  function drawLoading() {
    ctx.save();
    ctx.translate(SIDE, 0);
    ctx.fillStyle = cssCol(Gfx.col('green_1'));
    ctx.fillRect(0, 0, MCW, MCH);
    const anim = Gfx.main.getAnim('loading_bar');
    const f = anim.store.frames[anim.base + anim.frames[
      Math.floor((performance.now() - shopT0) / 50) % anim.frames.length]];
    ctx.drawImage(f.img, f.sx, f.sy, f.sw, f.sh,
      Math.round(MCW * 0.5 - f.sw / 2), Math.round(MCH * 0.5 - f.sh / 2), f.sw, f.sh);
    fonts.nokia.draw(ctx, t('chargement'), MCW * 0.5, MCH * 0.5 - 15, 0xFFFFFF, 0);
    ctx.restore();
  }

  // carte en cours de retournement : |sin(coef*2π)| donne la largeur, le signe la face
  function drawFlipCard(o) {
    const s = Math.sin(o.coef * 6.28);
    const w = Math.max(1, Math.abs(s) * CW);
    const im = s > 0 ? cardImages[o.idx] : cardBack;
    if (im) ctx.drawImage(im, Math.round(o.x - w / 2), Math.round(o.y - CH / 2), Math.round(w), CH);
  }

  // cartes obtenues (Market.displayCards)
  function drawBought() {
    ctx.save();
    ctx.translate(SIDE, 0);
    ctx.fillStyle = cssCol(Gfx.col('green_0'));
    ctx.fillRect(0, 0, MCW, MCH);
    const hh = 40;
    ctx.fillStyle = cssCol(brighten(Gfx.col('green_0'), -10));
    ctx.fillRect(0, MCH - hh, MCW, hh);

    for (const o of bought) drawFlipCard(o);

    // description de la carte survolée, dans le bandeau du bas
    if (shopPhase === 'wait' && shopHover >= 0 && bought[shopHover]) {
      const desc = (CARDS[bought[shopHover].idx].desc || '').replace(/<br\/?>/g, '\n');
      const lines = desc.split('\n');
      const lh = fonts.nokia.height + 2;
      const top = (MCH - 20) - Math.round(lines.length * lh * 0.5);
      lines.forEach((ln, i) =>
        fonts.nokia.draw(ctx, ln, MCW * 0.5, top + i * lh, brighten(Gfx.col('green_0'), 50), 0));
    } else if (shopPhase === 'wait') {
      fonts.nokia.draw(ctx, t('cliquez pour ajouter à votre collection'), MCW * 0.5, MCH - 24,
        brighten(Gfx.col('green_0'), 50), 0);
    }
    ctx.restore();
  }

  // ---- Tombola (mod/Lottery.hx) : purement informative, l'achat se fait en Boutique
  let lotHover = false;      // survol de la carte du jour (change la description)
  function drawLottery() {
    ctx.save();
    ctx.translate(SIDE, 0);
    ctx.fillStyle = cssCol(Gfx.col('green_0'));
    ctx.fillRect(0, 0, MCW, MCH);
    ctx.fillStyle = cssCol(brighten(Gfx.col('green_0'), -10));
    ctx.fillRect(0, LOT_BY, MCW, LOT_BH);
    ctx.fillRect(0, MCH - LOT_FH, MCW, LOT_FH);

    // Loterine, ancrée en bas à droite
    ctx.drawImage(perso1, MCW - perso1.width, MCH - perso1.height);

    fonts.upheavel.draw(ctx, t('La tombola de Loterine'), MCW * 0.5, 2,
      brighten(Gfx.col('green_0'), 50), 0);

    // carte du jour + intitulé
    const card = CARDS[data.lotteryCard];
    const cx = 48, cy = LOT_BY + 40;
    const im = cardImages[card.idx];
    if (im) ctx.drawImage(im, Math.round(cx - CW / 2), Math.round(cy - CH / 2), CW, CH);
    fonts.upheavel.draw(ctx, t('Carte du jour :'), cx + 30, cy - 34 + 2, 0xFFFFFF, -1);

    // trois statistiques, valeurs à +100px du libellé
    const pct = (data.tickets > 0 && data.totalTickets > 0)
      ? (data.tickets / data.totalTickets) * 100 : 0;
    const vals = [String(data.tickets), String(data.totalTickets),
      `${Math.round(pct * 100) / 100}%`];
    for (let id = 0; id < 3; id++) {
      const ty = (cy - 34) + (id + 1) * 12 + 10;
      fonts.nokia.draw(ctx, LOTTERY_STATS[id], cx + 30 + 2, ty + 2, 0xFFFFFF, -1);
      const vx = cx + 30 + 100;
      fonts.nokia.draw(ctx, vals[id], vx + 2, ty + 2, 0xFFFFFF, -1);
      if (id < 2) {
        ctx.drawImage(ticketIcon, vx + fonts.nokia.measure(vals[id]) + 4, ty + 4);
      }
    }

    // description : celle de la carte au survol, sinon le texte de la tombola
    const text = lotHover ? (card.desc || '').replace(/<br\/?>/g, '\n') : LOTTERY_DESC;
    const maxw = 200;
    const lines = [];
    for (const para of text.split('\n')) {
      let cur = '';
      for (const w of para.split(' ')) {
        const t = cur ? `${cur} ${w}` : w;
        if (fonts.nokia.measure(t) > maxw && cur) { lines.push(cur); cur = w; }
        else cur = t;
      }
      lines.push(cur);
    }
    const lh = fonts.nokia.height + 2;
    const dh = lines.length * lh + 4;
    const dx = Math.round((MCW - maxw) * 0.5) - 30;
    const dy = LOT_BY + LOT_BH + Math.round((76 - dh) * 0.5);
    lines.forEach((ln, i) =>
      fonts.nokia.draw(ctx, ln, dx + 2, dy + i * lh + 2, brighten(Gfx.col('green_0'), 30), -1));

    // gagnant de la veille
    if (data.lotteryWinner) {
      fonts.nokia.draw(ctx, t('Gagnant d\'hier : '), 2 + 2, MCH - (LOT_FH + 1) + 2,
        brighten(Gfx.col('green_0'), 50), -1);
      fonts.nokia.draw(ctx, data.lotteryWinner,
        2 + 2 + fonts.nokia.measure(t('Gagnant d\'hier : ')), MCH - (LOT_FH + 1) + 2, 0xFFFFFF, -1);
    }
    ctx.restore();
  }

  // ---- Bazar (mod/Bazar.hx)
  const baz = {
    ready: false, phase: 'idle',   // 'idle' | 'deal' | 'loading' | 'gone'
    info: null,                    // réponse de /bazar
    card: null,                    // { idx, x, y } carte proposée
    price: 0,
    bubble: null,                  // { segments, t0 } réplique en cours
    buttons: [],                   // zones cliquables des 3 choix
    hover: -1,                     // choix survolé (effet enfoncé)
    showButs: false,
    emptyText: '',
    mephisDx: 0,                   // décalage de Mephistouf quand il s'en va
  };

  // remplace les jetons de Lang.rep et colore les parties variables
  function bazarText(tpl, cardIdx, price) {
    const c = CARDS[cardIdx] || { name: '?', freq: 'C' };
    const rnd = () => CARDS[Math.floor(Math.random() * CARDS.length)].name;
    const parts = [];
    const map = {
      '%1': { t: c.name, col: 0x55BB00 },
      '%2': { t: String(price), col: 0xFF4444 },
      '%3': { t: FREQ_FR[FREQ_ORDER[c.freq]], col: 0x004400 },
      '%4': { t: rnd(), col: 0xAA8800 },
      '%5': { t: rnd(), col: 0xAA8800 },
    };
    const re = /%[1-5]/g;
    let last = 0, m;
    while ((m = re.exec(tpl))) {
      if (m.index > last) parts.push({ t: tpl.slice(last, m.index), col: 0x004400 });
      parts.push(map[m[0]]);
      last = re.lastIndex;
    }
    if (last < tpl.length) parts.push({ t: tpl.slice(last), col: 0x004400 });
    return parts;
  }
  const pick = (a) => a[Math.floor(Math.random() * a.length)];

  function say(list, cardIdx, price) {
    baz.bubble = { segments: bazarText(pick(list), cardIdx, price), t0: performance.now() };
    // l'apparition est animée (Tween + Spawn du Flash) : il faut donc redessiner
    // pendant toute sa durée, sinon la bulle reste figée à son opacité initiale (0)
    const bub = baz.bubble;
    const step = () => {
      if (baz.bubble !== bub) return;                 // une autre réplique a pris la main
      render();
      if (performance.now() - bub.t0 < BUBBLE_IN) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // découpe les segments colorés en lignes, pour une largeur donnée
  function wrapSegments(segments, maxw) {
    const lines = [[]];
    let w = 0;
    for (const seg of segments) {
      for (const word of seg.t.split(/(\s+)/)) {
        if (!word) continue;
        const ww = fonts.nokia.measure(word);
        if (w + ww > maxw && w > 0 && word.trim()) { lines.push([]); w = 0; }
        lines[lines.length - 1].push({ t: word, col: seg.col });
        w += ww;
      }
    }
    return lines;
  }

  function drawBazar() {
    ctx.save();
    ctx.translate(SIDE, 0);
    const dark = brighten(Gfx.col('green_0'), -10);
    ctx.fillStyle = cssCol(Gfx.col('green_0'));
    ctx.fillRect(0, 0, MCW, MCH);
    ctx.fillStyle = cssCol(dark);
    ctx.fillRect(0, 0, MCW, 24);
    ctx.fillRect(0, BAZ_DIALOG_Y, MCW, BAZ_DIALOG_H);

    // « La bazar » dans Lang.hx (COLLECTION_TITLE_BAZAR) : coquille de Motion Twin,
    // corrigée ici — c'est le seul écart volontaire au texte d'origine.
    fonts.upheavel.draw(ctx, t('Le bazar de Mephistouf'), MCW * 0.5, 2,
      brighten(Gfx.col('green_0'), 50), 0);

    if (baz.phase === 'deal' || baz.phase === 'loading') {
      ctx.drawImage(perso2, MCW - perso2.width + baz.mephisDx, MCH - perso2.height);
    }

    // texte affiché quand il n'y a pas d'affaire en cours
    if (baz.emptyText) {
      const lines = wrapSegments([{ t: baz.emptyText, col: brighten(Gfx.col('green_0'), 50) }],
        MCW - 72);
      const lh = fonts.nokia.height + 2;
      lines.forEach((ln, i) => {
        let x = Math.round((MCW - lineWidth(ln)) * 0.5);
        for (const s of ln) {
          fonts.nokia.draw(ctx, s.t, x + 2, BAZ_DIALOG_Y - 50 + i * lh + 2, s.col, -1);
          x += fonts.nokia.measure(s.t);
        }
      });
    }

    // carte proposée
    if (baz.card) {
      const im = cardImages[baz.card.idx];
      if (im) ctx.drawImage(im, Math.round(baz.card.x - CW / 2), Math.round(baz.card.y - CH / 2), CW, CH);
    }

    // bulle de dialogue : deux rectangles arrondis (violet clair puis blanc)
    if (baz.bubble) {
      const ma = 12, ma2 = 116, fma = 4, scroll = 20;
      const ww = MCW - (ma + ma2);
      const lines = wrapSegments(baz.bubble.segments, ww - 2 * fma);
      const lh = fonts.nokia.height + 2;
      const hh = lines.length * lh + 5;
      // le texte monte de 20px en apparaissant (Tween + Spawn)
      const t = Math.min(1, (performance.now() - baz.bubble.t0) / BUBBLE_IN);
      const e = 1 - Math.pow(1 - t, 2);
      const bx = ma, by = BAZ_DIALOG_Y + ma + scroll * (1 - e);
      ctx.save();
      ctx.globalAlpha = e;
      roundRect(bx, by, ww, hh, 8, 0xEECCFF, 0x004400);
      roundRect(bx + 1.5, by + 1.5, ww - 3, hh - 3, 5, 0xFFFFFF, null);
      lines.forEach((ln, i) => {
        let x = bx + fma;
        for (const s of ln) {
          fonts.nokia.draw(ctx, s.t, x + 2, by + 2 + i * lh + 2, s.col, -1);
          x += fonts.nokia.measure(s.t);
        }
      });
      ctx.restore();
    }

    // les trois choix
    baz.buttons = [];
    if (baz.phase === 'deal' && baz.bubble && baz.showButs) {
      const by = BAZ_DIALOG_Y + BAZ_DIALOG_H + 5;
      const widths = BAZAR_CHOICES.map(l => Math.round(fonts.nokia.measure(l) + 3 + 8 + 12));
      let free = MCW - 98 - widths.reduce((a, b) => a + b, 0);
      const ec = free / (BAZAR_CHOICES.length + 1);
      let x = ec;
      BAZAR_CHOICES.forEach((label, i) => {
        const ww = widths[i];
        const down = baz.hover === i;
        const y = by + (down ? 1 : 0);
        ctx.fillStyle = cssCol(Gfx.col('green_1'));
        ctx.fillRect(Math.round(x), y, ww, 12);
        if (!down) {
          ctx.fillStyle = cssCol(Gfx.col('green_2'));
          ctx.fillRect(Math.round(x), y + 12, ww, 1);
        }
        const ip = Gfx.main.get(0, 'icon_play');
        ctx.drawImage(ip.img, ip.sx, ip.sy, 8, 8, Math.round(x) + 6, y + 2, 8, 8);
        fonts.nokia.draw(ctx, label, Math.round(x) + 16, y + 1, 0xFFFFFF, -1);
        baz.buttons.push({ i, x: SIDE + Math.round(x), y, w: ww, h: 12 });
        x += ww + ec;
      });
    }

    // barre d'attente pendant la requête
    if (baz.phase === 'loading') {
      const anim = Gfx.main.getAnim('loading_bar');
      const f = anim.store.frames[anim.base + anim.frames[
        Math.floor(performance.now() / 50) % anim.frames.length]];
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.drawImage(f.img, f.sx, f.sy, f.sw, f.sh,
        Math.round((MCW - 70) * 0.5), BAZ_DIALOG_Y + BAZ_DIALOG_H + 16, f.sw, f.sh);
      ctx.restore();
    }
    ctx.restore();
  }

  const lineWidth = (ln) => ln.reduce((w, s) => w + fonts.nokia.measure(s.t), 0);

  function roundRect(x, y, w, h, r, fill, stroke) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fillStyle = cssCol(fill);
    ctx.fill();
    if (stroke != null) {
      ctx.strokeStyle = cssCol(stroke);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  function render() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = cssCol(Gfx.col('green_0'));
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    drawSideMenu();
    if (section === 0) {
      drawCollection();
      drawArrow();
      panel.style.display = 'none';
    } else if (section === 1) {
      panel.style.display = 'none';
      if (shopPhase === 'loading') drawLoading();
      else if (shopPhase === 'shop') {
        drawShop();
        if (shopErr) {
          fonts.nokia.draw(ctx, shopErr, SIDE + MCW * 0.5, MCH - 14, 0xFFDDDD, 0);
        }
      } else drawBought();
    } else if (section === 2) {
      drawLottery();
      panel.style.display = 'none';
    } else {
      drawBazar();
      panel.style.display = 'none';
    }
  }

  // ---- achat : Market.buy -> displayLoading -> receive -> displayCards
  async function buy(id) {
    if (shopPhase !== 'shop') return;
    shopErr = '';
    shopPhase = 'loading';
    shopT0 = performance.now();
    const loop = () => { if (shopPhase === 'loading') { render(); requestAnimationFrame(loop); } };
    loop();

    const type = ['single', 'pack', 'ticket'][id];
    let r;
    try { r = await api('/shop/buy', { method: 'POST', body: { type } }); }
    catch (e) { r = { error: 'net' }; }

    if (r.error) {
      shopPhase = 'shop';
      shopErr = r.error === 'no_tokens' ? t('pas assez de jetons !') : t('erreur');
      render();
      return;
    }
    setTokens(r.tokens);

    // un ticket n'affiche pas de carte : on bascule sur la Tombola (buts[2].select),
    // qui a besoin du compteur à jour — c'est le seul cas où l'on attend la réponse
    if (!(r.cards || []).length) {
      data = await api('/collection');
      list = buildList();
      shopPhase = 'shop';
      section = 2;
      startFlash(2);
      render();
      return;
    }
    // la collection se rafraîchit pendant que les cartes se révèlent
    api('/collection').then(d => { data = d; list = buildList(); }).catch(() => {});
    await revealCards(r.cards);
  }

  async function revealCards(idxs) {
    // les vignettes obtenues doivent être chargées avant d'être retournées
    await Promise.all(idxs.map(async i => {
      if (!cardImages[i]) {
        try { cardImages[i] = await img(`${CARDS_DIR}/card_${i}.png`); } catch (e) { /* ignore */ }
      }
    }));

    // 1 carte au centre, sinon une grille de 5x2 (Market.displayCards)
    bought = idxs.map((idx, k) => idxs.length === 1
      ? { idx, x: MCW * 0.5, y: MCH * 0.5, coef: 0.75 }
      : { idx, x: 74 + (k % 5) * (CW + 3), y: 50 + Math.floor(k / 5) * (CH + 3), coef: 0.75 });

    shopPhase = 'reveal';
    shopT0 = performance.now();
    const step = () => {
      if (shopPhase !== 'reveal') return;
      const frame = (performance.now() - shopT0) / 25;      // 40 fps d'origine
      let done = true;
      bought.forEach((o, k) => {
        // chaque carte démarre 16 images après la précédente et se retourne en 20
        const c = Math.max(0, Math.min(1, (frame - (k + 3) * 16) / 20));
        if (c < 1) done = false;
        o.coef = 0.75 - c * 0.5;
      });
      render();
      if (done) { shopPhase = 'wait'; render(); }
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // les cartes rejoignent l'icône Collection une par une (Market.eatCard)
  function eatCards() {
    shopPhase = 'eat';
    const queue = bought.slice();
    const t0 = performance.now();
    const flying = [];
    const step = () => {
      const el = performance.now() - t0;
      // une carte part toutes les 4 images (timer++ > 3)
      while (queue.length && flying.length < Math.floor(el / 100) + 1) {
        const o = queue.shift();
        flying.push({ o, sx: o.x, sy: o.y, t0: performance.now() });
      }
      for (const f of flying.slice()) {
        const t = Math.min(1, (performance.now() - f.t0) / 300);
        const c = 0.5 - Math.cos(t * Math.PI) * 0.5;          // curveInOut
        f.o.x = f.sx + (-42 - f.sx) * c;
        f.o.y = f.sy + (35 - f.sy) * c;
        if (t >= 1) {
          bought.splice(bought.indexOf(f.o), 1);
          flying.splice(flying.indexOf(f), 1);
          startFlash(0);                                      // flash sur l'icône Collection
        }
      }
      render();
      if (bought.length) requestAnimationFrame(step);
      else {
        // retour à la boutique après un court temps mort
        setTimeout(() => { shopPhase = 'shop'; render(); }, 300);
      }
    };
    requestAnimationFrame(step);
  }

  // ---- Bazar : arrivée de la carte, réponses de Mephistouf, animations de sortie
  async function openBazar() {
    baz.ready = true;
    baz.emptyText = '';
    baz.bubble = null;
    baz.card = null;
    baz.showButs = false;
    baz.mephisDx = 0;
    const b = await api('/bazar');
    baz.info = b;
    if (b.count < b.minCards) {
      baz.phase = 'gone';
      baz.emptyText = t('Il te faut au moins %1 cartes pour pouvoir entrer dans le bazar de Mephistouf !!', b.minCards);
      render();
      return;
    }
    if (!b.deal) {
      baz.phase = 'gone';
      baz.emptyText = BAZAR_END;
      render();
      return;
    }
    initDeal(b.deal);
  }

  // la carte glisse de (-42,35) jusqu'au centre, puis Mephistouf fait son offre
  async function initDeal(deal) {
    baz.phase = 'deal';
    baz.price = deal.price;
    baz.showButs = false;
    if (!cardImages[deal.card]) {
      try { cardImages[deal.card] = await img(`${CARDS_DIR}/card_${deal.card}.png`); }
      catch (e) { /* ignore */ }
    }
    baz.card = { idx: deal.card, x: -42, y: 35 };
    const tx = MCW * 0.5, ty = BAZ_DIALOG_Y - 37;
    const t0 = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - t0) / 500);
      const c = 0.5 - Math.cos(t * Math.PI) * 0.5;
      baz.card.x = -42 + (tx + 42) * c;
      baz.card.y = 35 + (ty - 35) * c;
      render();
      if (t < 1) requestAnimationFrame(step);
      else { say(BAZAR.OFFER, baz.card.idx, baz.price); baz.showButs = true; render(); }
    };
    requestAnimationFrame(step);
  }

  function cardLeave(toMephis) {
    if (!baz.card) return;
    const c = baz.card;
    const tx = toMephis ? MCW - perso2.width * 0.5 : -38;
    const ty = toMephis ? MCH - perso2.height * 0.5 : 35;
    const sx = c.x, sy = c.y, t0 = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - t0) / 500);
      const e = 0.5 - Math.cos(t * Math.PI) * 0.5;
      c.x = sx + (tx - sx) * e;
      c.y = sy + (ty - sy) * e;
      render();
      if (t < 1) requestAnimationFrame(step);
      else { baz.card = null; render(); }
    };
    requestAnimationFrame(step);
  }

  // Mephistouf s'en va vers la droite, puis le texte de fermeture s'affiche
  function mephisLeave() {
    const t0 = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - t0) / 800);
      baz.mephisDx = 120 * (t * t);
      render();
      if (t < 1) requestAnimationFrame(step);
      else { baz.phase = 'gone'; baz.bubble = null; baz.emptyText = BAZAR_END; render(); }
    };
    requestAnimationFrame(step);
  }

  async function bazarChoose(i) {
    if (baz.phase !== 'deal' || !baz.showButs) return;
    baz.showButs = false;
    baz.phase = 'loading';
    render();
    const loop = () => { if (baz.phase === 'loading') { render(); requestAnimationFrame(loop); } };
    loop();

    const action = ['no', 'more', 'ok'][i];
    let r;
    try { r = await api('/bazar/answer', { method: 'POST', body: { action } }); }
    catch (e) { r = {}; }
    baz.phase = 'deal';
    if (r.tokens != null) setTokens(r.tokens);
    // la collection est rafraîchie en tâche de fond : l'attendre ici ajouterait un
    // second aller-retour réseau avant que Mephistouf ne réponde
    if (r.sold != null) {
      api('/collection').then(d => { data = d; list = buildList(); }).catch(() => {});
    }

    const cardIdx = baz.card ? baz.card.idx : 0;
    if (r.quit) {                       // Mephistouf s'en va
      say(BAZAR.QUIT, cardIdx, baz.price);
      cardLeave(false);
      setTimeout(mephisLeave, BAZ_WAIT);
      return;
    }
    if (r.raised != null) {             // il monte son prix
      baz.price = r.raised;
      say(BAZAR.RAISE, cardIdx, baz.price);
      baz.showButs = true;
      render();
      return;
    }
    if (r.stay != null) {               // il ne bouge pas
      say(BAZAR.STAY, cardIdx, baz.price);
      baz.showButs = true;
      render();
      return;
    }
    // vente conclue, refus, ou passage à la carte suivante
    if (r.sold != null) { say(BAZAR.DEAL, cardIdx, baz.price); cardLeave(true); }
    else if (r.giveup) { say(BAZAR.GIVE_UP, cardIdx, baz.price); cardLeave(false); }
    else { say(BAZAR.NEXT, cardIdx, baz.price); cardLeave(false); }

    setTimeout(() => {
      if (r.deal) initDeal(r.deal);
      else {
        say(BAZAR.FINISH, cardIdx, baz.price);
        setTimeout(mephisLeave, BAZ_WAIT);
      }
    }, BAZ_WAIT);
  }

  // ---- vignettes de cartes préchargées
  const cardImages = {};
  await Promise.all(list.map(async o => {
    try { cardImages[o.idx] = await img(`${CARDS_DIR}/card_${o.idx}.png`); } catch (e) { /* ignore */ }
  }));

  // ---- interactions
  const at = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) / 2, y: (e.clientY - r.top) / 2 };
  };
  const buyAt = (p) => buyButtons.findIndex(b =>
    p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);

  // ---- Collection : info-bulle de la carte survolée (nom, rareté, mojo, effet)
  // Carte de la grille sous le curseur (repère du cadre), ou null.
  function collectionCardAt(p) {
    if (section !== 0 || scrollAnim || !p) return null;
    const mx = p.x - SIDE - MX, my = p.y - MY;
    if (mx < 0 || my < 0) return null;
    const gx = Math.floor(mx / (CW + EC)), gy = Math.floor(my / (CH + EC));
    if (gx >= XMAX || gy >= YMAX || mx - gx * (CW + EC) >= CW || my - gy * (CH + EC) >= CH) return null;
    return list[page * PER_PAGE + gy * XMAX + gx] || null;
  }
  const RARITY = { C: [t('commune'), 'c'], U: [t('normale'), 'u'], R: [t('rare'), 'r'] };
  let tipIdx = -1;
  function showTip(o, p) {
    if (!o) { if (tipIdx !== -1) { tipIdx = -1; tip.hidden = true; } return; }
    if (o.idx !== tipIdx) {
      tipIdx = o.idx;
      const c = o.card;
      const [rname, rcls] = RARITY[c.freq] || RARITY.C;
      const desc = (c.desc || '').replace(/<br\/?>/g, '\n');
      const qty = o.num === 0 ? `<span class="tip-none">${t('non possédée')}</span>` : `x${o.num}`;
      tip.innerHTML = `<div class="tip-name">${c.fullName || c.name}<span class="tip-qty">${qty}</span></div>
        <div class="tip-meta"><span class="tip-rar ${rcls}">${t('Carte %1', t(rname))}</span> — ${t('mojo : %1', c.mojo)}</div>
        <div class="tip-desc">${desc}</div>`;
      tip.hidden = false;
    }
    // position en pixels écran (le cadre est affiché x2), à droite/sous le curseur,
    // rabattue de l'autre côté quand elle déborderait du cadre
    const sx = p.x * 2 + 14, sy = p.y * 2 + 18;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    tip.style.left = (sx + tw > W * 2 ? p.x * 2 - 10 - tw : sx) + 'px';
    tip.style.top = (sy + th > H * 2 ? p.y * 2 - 8 - th : sy) + 'px';
  }

  // carte obtenue sous le curseur (repère du module)
  const boughtAt = (p) => bought.findIndex(o =>
    Math.abs(p.x - SIDE - o.x) < CW / 2 && Math.abs(p.y - o.y) < CH / 2);

  canvas.addEventListener('mousemove', (e) => {
    mouse = at(e);
    const inSide = mouse.x < SIDE;
    const mx = mouse.x - SIDE;
    const onEdge = section === 0 && !inSide && scrollDir(mx) !== 0;
    const prevBuy = hoverBuy, prevHover = shopHover, prevLot = lotHover;
    hoverBuy = (section === 1 && shopPhase === 'shop') ? buyAt(mouse) : -1;
    shopHover = (section === 1 && shopPhase === 'wait') ? boughtAt(mouse) : -1;
    // carte du jour de la Tombola : centre (48, 82) dans le repère du module
    lotHover = section === 2
      && Math.abs(mx - 48) < CW / 2 && Math.abs(mouse.y - (LOT_BY + 40)) < CH / 2;
    const prevBaz = baz.hover;
    baz.hover = section === 3
      ? (baz.buttons.find(b => mouse.x >= b.x && mouse.x <= b.x + b.w
          && mouse.y >= b.y && mouse.y <= b.y + b.h) || { i: -1 }).i
      : -1;
    if (section === 3 && baz.hover !== prevBaz) { render(); return; }
    canvas.style.cursor = (inSide || hoverBuy >= 0 || baz.hover >= 0 || shopPhase === 'wait')
      ? 'pointer' : (onEdge ? 'none' : 'default');
    showTip(collectionCardAt(mouse), mouse);
    if (section !== 0 && hoverBuy === prevBuy && shopHover === prevHover && lotHover === prevLot) return;
    render();
  });
  canvas.addEventListener('mouseleave', () => {
    mouse = null; hoverBuy = -1; shopHover = -1; showTip(null); render();
  });
  canvas.addEventListener('click', (e) => {
    const p = at(e);
    if (p.x < SIDE) {
      // pas de changement de section pendant une animation d'achat
      if (shopPhase !== 'shop' && shopPhase !== 'wait') return;
      const id = Math.floor(p.y / SIDE);
      if (id >= 0 && id < 4 && id !== section) {
        section = id;
        showTip(null);
        shopErr = '';
        if (shopPhase === 'wait') { bought = []; shopPhase = 'shop'; }
        startFlash(id);      // ButSec.light() : flash blanc sur l'icône et le fond
        if (id === 3 && !baz.ready) openBazar();   // Module.init() du Bazar
        render();
      }
      return;
    }
    if (section === 1) {
      if (shopPhase === 'wait') { eatCards(); return; }
      if (shopPhase !== 'shop') return;
      const b = buyAt(p);
      if (b >= 0) buy(buyButtons[b].id);
      return;
    }
    if (section === 3) {
      const b = baz.buttons.find(b => p.x >= b.x && p.x <= b.x + b.w
        && p.y >= b.y && p.y <= b.y + b.h);
      if (b) bazarChoose(b.i);
      return;
    }
    if (section !== 0) return;
    const mx = p.x - SIDE;
    if (mx < MARGIN_SCROLL) startScroll(-1);
    else if (mx > MCW - MARGIN_SCROLL) startScroll(1);
  });

  render();
}
main().catch(e => console.error(e));
