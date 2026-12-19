// Page Bonus : même mise en scène que la page Cartes (cadre 400x208 affiché x2, menu
// latéral de sections en 52x52), avec trois sections — Jetons, Cartes et Kitsune.
// Les icônes de Jetons et Cartes sont provisoires : on réutilise le jeton et le dos de
// carte existants (pas d'entrée pour Bonus dans ui_col_icons.png). Celle de Kitsune est
// le coffre du jeu (sprite BONUS_CHEST de gfx/bonus.png, même facture pixel art que
// les icônes de la page Cartes).
import { buildShell, requireLogin, api, setTokens, ASSET_V } from '../site.js';
import { t } from '../tidbar.js';
import { CARDS, CARDS_DIR } from '../data.js';
import { initGfx, Gfx } from '../game/gfx.js';
import { loadFonts } from '../game/bitmapfont.js';
import { brighten, cssCol } from '../game/engine.js';

const W = 400, H = 208;              // même cadre que Collection.hx
const SIDE = 52;                     // ButSec.SIDE
const MCW = W - SIDE, MCH = H;       // zone module
const SECTIONS = [t('Jetons'), t('Cartes'), t('Coffres')];
const HEAD_H = 24;                   // bandeau de titre, comme la Boutique
const DESC_Y = 150, DESC_H = 58;     // bandeau du bas
// Calage du buste. L'ombre portée est incrustée dans le PNG, décalée de 6 px à droite
// et 4 px en bas (make_kitsune_assets.py). Le décalage vertical de 8 px fait donc
// déborder toute la bande d'ombre du bas hors cadre : le buste est franchement posé au
// sol. -6 en x : c'est le RENARD qui touche le bord droit, sa bande d'ombre passant
// hors cadre derrière lui.
const KITSUNE_DX = [-6];
const KITSUNE_DY = 8;

// `?v=` : ces visuels d'interface évoluent encore (le personnage, les icônes), et leur
// URL est stable — sans version le navigateur resservirait sa copie. Cf. ASSET_V.
const img = (src) => new Promise((res, rej) => {
  const i = new Image(); i.onload = () => res(i); i.onerror = rej;
  i.src = `${src}?v=${ASSET_V}`;
});
const fmt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

// « 3h 07m » — le bonus se recharge à minuit, heure du serveur
function countdown(sec) {
  if (sec == null || sec < 0) return '';
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}

async function main() {
  const content = buildShell('bonus');
  await requireLogin(content);
  const [data0, , fonts, secBg, token, cardBack, border] = await Promise.all([
    api('/bonus'), initGfx(), loadFonts(),
    img('img/ui_col_section_bg.png'), img('img/ui_token.png'), img('img/ui_card_back.png'),
    // même liseré jaune-vert que la sélection des cartes en début de partie (Card.fxOver)
    img('img/ui_card_hover_border.png'),
  ]);
  // le buste de Kitsune (make_kitsune_assets.py, illustration 1)
  const foxes = [{ bust: await img('img/ui_col_perso_kitsune1.png') }];
  let data = data0;
  setTokens(data.tokens);

  content.innerHTML = `
    <div class="collection-wrap">
      <canvas id="col" width="${W * 2}" height="${H * 2}"></canvas>
    </div>`;
  const canvas = document.getElementById('col');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.setTransform(2, 0, 0, 2, 0, 0);

  let section = 0, mouse = null, flash = null;
  let claimButton = null;            // zone cliquable, en coordonnées natives
  let hoverClaim = false;
  let busy = false;
  let msg = '';                      // erreur éventuelle du serveur
  let reveal = 0;                    // 0..1 : le gain grossit à la révélation

  function startFlash(id) {
    flash = { id, coef: 1 };
    const step = () => {
      if (!flash) return;
      flash.coef -= 0.07;            // mt.fx.Flash(icon, 0.07)
      if (flash.coef <= 0) flash = null;
      render();
      if (flash) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ---- menu latéral (ButSec.hx)
  function drawSideMenu() {
    for (let i = 0; i < SECTIONS.length; i++) {
      const y = i * SIDE;
      ctx.drawImage(secBg, 0, y);
      const on = i === section;
      if (i === 0) {
        // jeton 9x9 agrandi x3 au plus proche voisin : il reste net
        const s = 27;
        ctx.drawImage(token, Math.round(SIDE * 0.5 - s / 2), Math.round(y + SIDE * 0.5 + 2 - s / 2), s, s);
      } else if (i === 1) {
        const w = 26, h = Math.round(26 * 62 / 43);
        ctx.drawImage(cardBack, Math.round(SIDE * 0.5 - w / 2), Math.round(y + SIDE * 0.5 + 2 - h / 2), w, h);
      } else {
        // coffre : sprite BONUS_CHEST (32x32) de l'atlas des bonus, à sa taille native
        const fr = Gfx.bonus.get(2, 'main');
        ctx.drawImage(fr.img, fr.sx, fr.sy, fr.sw, fr.sh,
          Math.round(SIDE * 0.5 - fr.sw / 2), Math.round(y + SIDE * 0.5 + 2 - fr.sh / 2), fr.sw, fr.sh);
      }
      if (flash && flash.id === i && flash.coef > 0) {
        ctx.save();
        ctx.fillStyle = `rgba(255,255,255,${flash.coef * 0.5})`;
        ctx.fillRect(0, y, SIDE, SIDE);
        ctx.restore();
      }
      fonts.nokia.draw(ctx, SECTIONS[i], SIDE * 0.5, y - 1 + 2,
        on ? 0xFFFFFF : Gfx.col('green_0'), 0);
    }
    // le reste de la colonne au même fond que les cases, pour ne pas laisser de trou
    ctx.fillStyle = cssCol(brighten(Gfx.col('green_0'), -25));
    ctx.fillRect(0, SECTIONS.length * SIDE, SIDE, MCH - SECTIONS.length * SIDE);
  }

  // bouton vert de la Boutique : fond green_1, ombre green_2, contenu abaissé au survol.
  // `minW` impose une largeur commune à plusieurs boutons ; le contenu est alors centré.
  function drawButton(label, cx, y, down, minW = 0) {
    const tw = fonts.nokia.measure(label);
    const ww = Math.round(Math.max(minW, tw + 3 + 8 + 12));
    const hh = 12;
    const bx = Math.round(cx - ww * 0.5);
    const by = y + (down ? 1 : 0);
    ctx.fillStyle = cssCol(Gfx.col('green_1'));
    ctx.fillRect(bx, by, ww, hh);
    if (!down) {
      ctx.fillStyle = cssCol(Gfx.col('green_2'));
      ctx.fillRect(bx, by + hh, ww, 1);
    }
    const ip = Gfx.main.get(0, 'icon_play');
    const ix = bx + Math.round((ww - (8 + 2 + tw)) / 2);
    ctx.drawImage(ip.img, ip.sx, ip.sy, 8, 8, ix, by + 2, 8, 8);
    fonts.nokia.draw(ctx, label, ix + 10 + 2, by - 1 + 2, 0xFFFFFF, -1);
    return { x: SIDE + bx, y: by, w: ww, h: hh };
  }
  // gabarit commun aux deux boutons de Kitsune : la largeur du plus long libellé
  const KIT_BTN_W = Math.max(...[t('ouvrir'), t('acheter')]
    .map(l => Math.round(fonts.nokia.measure(l) + 3 + 8 + 12)));

  // Bulle de dialogue, reprise de celle de Mephistouf (drawBazar dans cartes.js) :
  // deux rectangles arrondis, violet clair cerné de vert foncé puis blanc, texte nokia.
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
  const BUBBLE_FMA = 4;                  // marge interne, comme au Bazar
  const BUBBLE_IN = 250;                 // mt.fx.Spawn(bub, 0.1) : 10 images à 40 fps
  // découpe des segments colorés en lignes, pour une largeur donnée (comme au Bazar)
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
  // Bulle : segments colorés, apparition animée comme une réplique de Mephistouf (le
  // texte monte de 20px en se révélant, Tween + Spawn) — t0 = instant d'apparition.
  function drawBubble(segments, x, y, w, t0 = 0) {
    const lines = wrapSegments(segments, w - 2 * BUBBLE_FMA);
    const lh = fonts.nokia.height + 2;
    const hh = lines.length * lh + 5;
    const t = Math.min(1, (performance.now() - t0) / BUBBLE_IN);
    const e = 1 - Math.pow(1 - t, 2);
    const by = y + 20 * (1 - e);
    ctx.save();
    ctx.globalAlpha = e;
    roundRect(x, by, w, hh, 8, 0xEECCFF, 0x004400);
    roundRect(x + 1.5, by + 1.5, w - 3, hh - 3, 5, 0xFFFFFF, null);
    lines.forEach((ln, i) => {
      let lx = x + BUBBLE_FMA;
      for (const sg of ln) {
        fonts.nokia.draw(ctx, sg.t, lx + 2, by + 2 + i * lh + 2, sg.col, -1);
        lx += fonts.nokia.measure(sg.t);
      }
    });
    ctx.restore();
    return hh;
  }
  // remplace %1 (nom de carte, vert) / %2 (jetons, rouge) et colore les parties variables
  function kitText(tpl, vars) {
    const map = {
      '%1': { t: vars.card || '', col: 0x55BB00 },
      '%2': { t: String(vars.amount || ''), col: 0xFF4444 },
    };
    const parts = [];
    const re = /%[12]/g;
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

  function wrapLines(text, maxw) {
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
    return lines;
  }

  function drawWrapped(text, cx, top, maxw, color) {
    const lines = wrapLines(text, maxw);
    const lh = fonts.nokia.height + 2;
    lines.forEach((ln, i) => fonts.nokia.draw(ctx, ln, cx, top + i * lh, color, 0));
    return lines.length * lh;
  }

  // ---- section Jetons
  function drawTokens() {
    claimButton = null;
    ctx.save();
    ctx.translate(SIDE, 0);
    const dark = brighten(Gfx.col('green_0'), -10);
    ctx.fillStyle = cssCol(Gfx.col('green_0'));
    ctx.fillRect(0, 0, MCW, MCH);
    ctx.fillStyle = cssCol(dark);
    ctx.fillRect(0, 0, MCW, HEAD_H);
    ctx.fillRect(0, DESC_Y, MCW, DESC_H);

    fonts.upheavel.draw(ctx, t('Le bonus du jour'), MCW * 0.5, 2,
      brighten(Gfx.col('green_0'), 50), 0);

    const cx = MCW * 0.5;
    if (!data.claimed) {
      // nokia et upheavel ont les accents mais pas le tiret cadratin ni l'apostrophe
      // typographique : s'en tenir aux caractères couverts, sinon le glyphe manque.
      const [lo, hi] = data.tiers || [20, 200];
      drawWrapped(t('Un lot de jetons t\'attend chaque jour.') + '\n'
        + t('Entre %1 et %2 jetons, toute valeur possible.', lo, hi),
        cx, 44, 240, 0xFFFFFF);
      // gros jeton, appât visuel
      ctx.drawImage(token, Math.round(cx - 18), 82, 36, 36);
      claimButton = drawButton(busy ? t('patientez') : t('réclamer'), cx, 128, hoverClaim && !busy);
    } else {
      drawWrapped(t('Bonus du jour déjà réclamé.'), cx, 40, 240, 0xFFFFFF);
      // le gain grossit à la révélation (mt.fx.Spawn), puis se stabilise
      const sc = 1 + Math.sin(Math.min(1, reveal) * Math.PI) * 0.6;
      const label = `+${fmt(data.amount)}`;
      ctx.save();
      ctx.translate(cx, 96);
      ctx.scale(sc, sc);
      fonts.upheavel.draw(ctx, label, 0, -8, 0xFFFFFF, 0);
      ctx.restore();
      const tw = fonts.upheavel.measure(label);
      ctx.drawImage(token, Math.round(cx + tw * 0.5 * sc + 4), 92, 12, 12);
      fonts.nokia.draw(ctx, t('Prochain bonus dans %1', countdown(data.nextIn)),
        cx, 126, brighten(Gfx.col('green_0'), 50), 0);
    }

    const foot = msg || t('Tu as %1 jetons.', fmt(data.tokens));
    drawWrapped(foot, cx, DESC_Y + 20, 260, msg ? 0xFF5555 : brighten(Gfx.col('green_0'), 50));
    ctx.restore();
  }

  /* ---- section Cartes -------------------------------------------------------
     Les cinq cartes du jour, identiques pour tout le monde, sont montrées face
     visible, retournées, rassemblées en un tas, mélangées, réétalées ; le joueur en
     désigne une, elle se retourne, et le reste suit une seconde plus tard.
     Le tirage de la position -> carte est fait PAR LE SERVEUR au moment du choix
     (POST /bonus/cards/pick) : le client ignore ce qu'il y a sous les dos. */
  const CW = 43, CH = 62, GAP = 12;                    // format GfxCard
  const CARD_STEP = CW + GAP;
  // Cadre commun aux cinq cartes et au bouton : le bouton était posé sous le cadre et
  // mordait le bandeau du bas. Le cadre s'arrête à 150, le bouton à 145.
  const CFRAME_Y = 60, CFRAME_H = 90;
  const CARDS_Y = 95;                                  // ordonnée du centre des cartes
  const CBTN_Y = 132;                                  // bouton, dans le même cadre
  const CARD_DROP = 4;                                 // la carte choisie descend d'un cran
  // Effet de la carte gagnée, sous les cartes, dans le bandeau du bas — comme la
  // description d'une carte dans la Boutique. Sous le cadre plutôt que dans la place
  // laissée par le bouton : les descriptions à rallonge (Mixer, trois lignes) y
  // débordaient sur les cartes. Bloc centré sur 172, de quoi tenir quatre lignes.
  const CDESC_CY = 172, CDESC_W = 336;
  const CARDS_X0 = Math.round((MCW - (5 * CW + 4 * GAP)) / 2) + CW / 2;
  const PHASES = {                                     // durées en millisecondes
    flip: 420, gather: 480, shuffle: 900, spread: 520,
    flipPicked: 420, wait: 1000, flipRest: 420,
  };
  const slotX = (i) => CARDS_X0 + i * CARD_STEP;

  let cardPhase = 'idle';        // idle | flip | gather | shuffle | spread
                                 // | pick | flipPicked | wait | flipRest | done
  let cardT0 = 0;
  let cardOrder = null;          // disposition renvoyée par le serveur, après le choix
  let cardSlot = -1;             // position choisie
  let cardHover = -1;
  let cardBusy = false;
  let cardMsg = '';
  let cardButton = null;
  const cardImages = {};         // idx -> Image, chargées à la demande

  async function loadCardImages(list) {
    await Promise.all(list.map(async (idx) => {
      if (cardImages[idx]) return;
      try { cardImages[idx] = await img(`${CARDS_DIR}/card_${idx}.png`); } catch (e) { /* ignore */ }
    }));
  }

  function cardAnim(next, ms) {
    cardPhase = next;
    cardT0 = performance.now();
    const step = () => {
      if (cardPhase !== next) return;                  // une autre phase a pris la main
      const t = (performance.now() - cardT0) / ms;
      render();
      if (t < 1) requestAnimationFrame(step);
      else onPhaseEnd(next);
    };
    requestAnimationFrame(step);
  }

  function onPhaseEnd(done) {
    const chain = { flip: 'gather', gather: 'shuffle', shuffle: 'spread' };
    if (chain[done]) { cardAnim(chain[done], PHASES[chain[done]]); return; }
    if (done === 'spread') { cardPhase = 'pick'; render(); return; }
    if (done === 'flipPicked') { cardAnim('wait', PHASES.wait); return; }
    if (done === 'wait') { cardAnim('flipRest', PHASES.flipRest); return; }
    if (done === 'flipRest') { cardPhase = 'done'; render(); }
  }

  // progression 0..1 de la phase en cours
  const phaseT = () => {
    const ms = PHASES[cardPhase];
    return ms ? Math.min(1, (performance.now() - cardT0) / ms) : 1;
  };
  const easeInOut = (t) => 0.5 - Math.cos(Math.min(1, Math.max(0, t)) * Math.PI) * 0.5;

  // position et coefficient de retournement d'une carte, selon la phase
  // coef 0 = dos, 1 = face
  function cardState(i) {
    const t = phaseT();
    const cx = MCW * 0.5;
    switch (cardPhase) {
      case 'flip': return { x: slotX(i), face: 1 - easeInOut(t) };
      case 'gather': return { x: slotX(i) + (cx - slotX(i)) * easeInOut(t), face: 0 };
      case 'shuffle': {
        // va-et-vient amorti autour du tas : c'est ce qui se lit comme un mélange
        const k = Math.sin(t * Math.PI * 6 + i * 1.7) * 9 * (1 - t * 0.35);
        return { x: cx + k, face: 0 };
      }
      case 'spread': return { x: cx + (slotX(i) - cx) * easeInOut(t), face: 0 };
      case 'pick': return { x: slotX(i), face: 0 };
      case 'flipPicked':
        // la carte descend en même temps qu'elle se retourne
        return { x: slotX(i), face: i === cardSlot ? easeInOut(t) : 0,
          dy: i === cardSlot ? CARD_DROP * easeInOut(t) : 0 };
      case 'wait': return { x: slotX(i), face: i === cardSlot ? 1 : 0,
        dy: i === cardSlot ? CARD_DROP : 0 };
      case 'flipRest':
        return { x: slotX(i), face: i === cardSlot ? 1 : easeInOut(t),
          dy: i === cardSlot ? CARD_DROP : 0 };
      case 'done': return { x: slotX(i), face: 1, dy: i === cardSlot ? CARD_DROP : 0 };
      default: return { x: slotX(i), face: 1 };
    }
  }

  // largeur = |cos| du demi-tour : la carte s'aplatit puis se rouvre sur l'autre face
  function drawCard(idx, cx, face, mark, dy = 0) {
    const w = Math.max(1, Math.abs(Math.cos(face * Math.PI)) * CW);
    const im = face > 0.5 ? cardImages[idx] : cardBack;
    const x = Math.round(cx - w / 2), y = Math.round(CARDS_Y + dy - CH / 2);
    if (im) ctx.drawImage(im, x, y, Math.round(w), CH);
    if (mark && w > CW * 0.9) ctx.drawImage(border, x, y, Math.round(w), CH);
  }

  function drawCards() {
    cardButton = null;
    ctx.save();
    ctx.translate(SIDE, 0);
    ctx.fillStyle = cssCol(Gfx.col('green_0'));
    ctx.fillRect(0, 0, MCW, MCH);
    const dark = brighten(Gfx.col('green_0'), -10);
    ctx.fillStyle = cssCol(dark);
    ctx.fillRect(0, 0, MCW, HEAD_H);
    ctx.fillRect(0, DESC_Y, MCW, DESC_H);
    ctx.fillStyle = cssCol(brighten(Gfx.col('green_0'), -25));
    ctx.fillRect(0, CFRAME_Y, MCW, CFRAME_H);
    fonts.upheavel.draw(ctx, t('Les cartes du jour'), MCW * 0.5, 2,
      brighten(Gfx.col('green_0'), 50), 0);

    const cx = MCW * 0.5;
    const pool = data.cards ? data.cards.pool : [];
    // aucune rareté cochée en administration : le tirage du jour n'existe pas
    // (un bonus déjà récupéré aujourd'hui reste montré normalement)
    if (data.cards && data.cards.disabled && cardPhase === 'idle') {
      drawWrapped(t('Le bonus des 5 cartes du jour est désactivé pour le moment.'), cx, 80, 300, 0xFFFFFF);
      ctx.restore();
      return;
    }
    if (cardPhase === 'idle') {
      // deux lignes, largeur 300 : à 260 la seconde débordait sur les cartes
      drawWrapped(t('Cinq cartes du jour, une seule sera pour toi.'), cx, 40, 300, 0xFFFFFF);
      // les cinq cartes du jour sont visibles d'emblée : on sait ce qui est en jeu,
      // c'est le mélange qui rend ensuite le choix aveugle
      for (let i = 0; i < 5; i++) {
        const im = cardImages[pool[i]] || cardBack;
        ctx.drawImage(im, Math.round(slotX(i) - CW / 2), Math.round(CARDS_Y - CH / 2));
      }
      cardButton = drawButton(cardBusy ? t('patientez') : t('récupérer'), cx, CBTN_Y, false);
    } else {
      const list = cardOrder || pool;
      for (let i = 0; i < 5; i++) {
        const st = cardState(i);
        const marked = (cardPhase === 'pick' && cardHover === i)
          || (cardSlot === i && ['flipPicked', 'wait', 'flipRest', 'done'].includes(cardPhase));
        drawCard(list[i], st.x, st.face, marked, st.dy || 0);
      }
      if (cardPhase === 'pick') {
        drawWrapped(t('Choisis une carte.'), cx, 48, 300, 0xFFFFFF);
      } else if (cardPhase === 'done' && cardSlot >= 0) {
        const c = CARDS[list[cardSlot]];
        drawWrapped(t('Tu obtiens : %1', c ? (c.fullName || c.name) : ''), cx, 48, 300, 0xFFFFFF);
        if (c && c.desc && !cardMsg) {
          const txt = c.desc.replace(/<br\/?>/g, '\n');
          const lh = fonts.nokia.height + 2;
          const top = Math.round(CDESC_CY - wrapLines(txt, CDESC_W).length * lh / 2);
          drawWrapped(txt, cx, top, CDESC_W, brighten(Gfx.col('green_0'), 50));
        }
      }
    }
    if (cardMsg) {
      drawWrapped(cardMsg, cx, DESC_Y + 20, 260, 0xFF5555);
    }
    ctx.restore();
  }

  // reprise d'un bonus déjà pris : tout est face visible, la carte gagnée est cerclée
  function restoreCards() {
    const cs = data.cards;
    if (!cs || !cs.claimed) return;
    cardOrder = cs.order;
    cardSlot = cs.slot;
    cardPhase = 'done';
  }

  /* ---- onglet Kitsune 1 -----------------------------------------------------
     Deux boutons en haut, et en dessous un défilement façon caisse à butin. Toute la
     mise en page tient à gauche du buste : celui-ci occupe x >= FREE_W à partir de
     y = 72, donc seuls les boutons, plus hauts que lui, pourraient le chevaucher. */
  const FREE_W = 208;                    // largeur utile à gauche du renard
  const ROW_Y = [28, 54];                // deux lignes, comme les offres de la Boutique
  const ROW_HINT_DY = 14;                // la ligne d'explication, juste sous chaque offre
  // Le bouton est décalé plus à droite que ne l'exige le libellé : à quatre chiffres,
  // le prix suivi du jeton s'étend jusqu'à ~173 et venait mordre son bord gauche.
  const ROW_LABEL_X = 6, ROW_COST_X = 132, ROW_BTN_CX = 210;
  const BAND_Y = 78, BAND_H = 120;       // bandeau du défilement, pleine largeur
  const REEL_X = 4, REEL_Y = 84, REEL_W = FREE_W - 8, REEL_H = 62;
  /* Estompage des deux bouts du défilement, pour qu'aucune carte ne soit tranchée net.
     À gauche il court jusqu'aux onglets ; à droite il démarre là où commence le museau
     (le buste est posé en x = 210) et s'achève à l'aplomb de l'oreille, relevée à 40 px
     du bord gauche de l'image : aucune carte ne dépasse au-delà. */
  const FADE_L = 34;
  const FADE_R0 = 210, FADE_R1 = 250;
  const KIT_GAIN_Y = 152;                // annonce du gain, dans le bandeau
  const KIT_MSG_BOTTOM = 208;            // messages d'état, juste sous le bandeau
  // même couleur et même police que les en-têtes du tableau de l'Administration
  const HINT_COL = 0xC4FF62;
  const HINTS = [t('jetons ou carte, une fois par jour'),
    t('une carte absente de ta collection')];
  const ITEM_W = 44, ITEM_PITCH = 50;    // une case de la caisse, et son pas
  const SPIN_MS = 2600;
  const SPIN_JITTER = 1000;              // + jusqu'à 1 s, tiré à chaque caisse (comme Fever)
  let spinMs = SPIN_MS;
  const FILLERS = 24;                    // cases de défilement avant le lot

  let boxPhase = 'idle';                 // idle | spin | done
  let boxT0 = 0;
  let reel = [];                         // cases affichées : {kind, amount, idx}
  let reelStop = 0;                      // index de la case gagnante
  let kitBusy = false;
  let kitMsg = '';
  let kitMsgErr = true;   // le message du bas est une erreur, sauf gain
  // Répliques de Kitsune (même ton que Mephistouf) : %1 = nom de carte, %2 = jetons.
  // Coffre : sarcastique pour les petits lots, sympathique pour les gros.
  const KIT_TOKENS_LOW = [
    t("Tiens, %2 jetons. Ne dépense pas tout d'un coup, hein."),
    t("%2 jetons... Bah, c'est déjà ça. Enfin, si on veut."),
    t("Ooooh, %2 jetons ! Attention à ne pas les perdre, ça irait vite."),
    t("Bon, %2 jetons. Le coffre était un peu vide aujourd'hui, désolé... ou pas."),
    t("%2 jetons. Je sais, je sais. Reviens demain, ce sera peut-être mieux."),
  ];
  const KIT_TOKENS_HIGH = [
    t("Ho ho ! %2 jetons ! Le coffre est généreux avec toi aujourd'hui."),
    t("Et voilà, %2 jetons rien que pour toi. Cadeau de la maison !"),
    t("Regarde-moi ça, %2 jetons ! La chance te sourit, dis donc."),
    t("%2 jetons ! Là je dis bravo. Va vite t'offrir une carte ou deux."),
  ];
  const KIT_CARD_LOW = [
    t("Une carte %1. Bon... c'est une commune, mais on ne crache pas dessus."),
    t("Tiens, %1. Tu l'avais sûrement déjà, mais un doublon ne fait de mal à personne."),
    t("%1 ! Enfin, ne t'emballe pas, ce n'est qu'une carte commune."),
    t("Le coffre te donne %1. Il paraît que ça fait plaisir. Il paraît."),
  ];
  const KIT_CARD_HIGH = [
    t("Oh, joli ! %1, une carte normale, tout droit sortie du coffre pour toi."),
    t("%1 ! Voilà qui va bien dans une collection. Bien joué !"),
    t("Regarde un peu : %1. Le coffre t'aime bien aujourd'hui."),
    t("Et une carte %1 pour toi ! Cadeau, de quoi siffler de joie."),
  ];
  const KIT_UNKNOWN = [
    t("Hmmmh bon voyons voir... tiens, j'ai trouvé %1 que tu n'avais pas !"),
    t("Merci, c'est un plaisir de faire affaire avec toi. Je t'ai dégoté %1, il me semble que tu ne l'avais pas encore."),
    t("Attends, je fouille dans mon sac... Ah, voilà : %1. Elle manquait à ta collection, non ?"),
    t("Pour %2 jetons je te sors %1. Une carte de plus dans ta collection, et une de moins dans mon sac !"),
    t("Alors, alors... %1 ! Celle-là tu ne l'avais pas, je le sais, je tiens mes comptes."),
    t("%1, et pour ce prix-là ! C'est un plaisir de faire affaire avec toi."),
    t("Voilà pour toi : %1. Ne me remercie pas, enfin si, remercie-moi un peu quand même."),
  ];
  /* Seuil à partir duquel Kitsune devient sympathique : 60 % de la plage du lot,
     comme les 40 jetons d'origine sur la plage 10..60. La plage est réglable en
     administration (le serveur l'envoie dans box.range), le seuil suit. */
  const KIT_HIGH_FRAC = 0.6;
  const kitHighMin = () => {
    const [lo, hi] = (kit().box && kit().box.range) || [10, 60];
    return lo + (hi - lo) * KIT_HIGH_FRAC;
  };
  let gain = null;        // { segments, t0 } annonce sous le défilement, indépendante du coffre
  // apparition animée de la bulle : redessiner pendant BUBBLE_IN, comme au Bazar
  function sayKit(segments) {
    gain = { segments, t0: performance.now() };
    const g = gain;
    const step = () => {
      if (gain !== g) return;
      render();
      if (performance.now() - g.t0 < BUBBLE_IN) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  let kitMsgTimer = null;
  /* Les messages d'état ne sont plus déduits de l'état : affichés en permanence, ils
     donnaient l'impression d'une erreur avant même toute tentative. Ils n'apparaissent
     donc qu'au clic, et s'effacent seuls. */
  const KIT_MSG_MS = 4000;
  function setKitMsg(text, isErr = true) {
    kitMsg = text; kitMsgErr = isErr;
    clearTimeout(kitMsgTimer);
    if (text) kitMsgTimer = setTimeout(() => { kitMsg = ''; render(); }, KIT_MSG_MS);
    render();
  }
  let boxButton = null, unknownButton = null;
  let kitHover = 0;                      // 1 = coffre, 2 = carte inconnue

  const kit = () => data.kitsune || { box: {}, unknown: {} };

  // vitrine : des jetons et des cartes communes ou normales, tirés au hasard côté
  // client — purement décoratif, le lot réel vient du serveur
  // `miss` : liste imposée de cartes (l'achat d'une inconnue ne doit faire défiler QUE
  // des cartes non découvertes, le client ignorant la collection du joueur). Sans elle
  // c'est le coffre : jetons ou carte commune/normale.
  function fillerItem(miss) {
    if (miss) return { kind: 'card', idx: miss[Math.floor(Math.random() * miss.length)] };
    const amounts = kit().box.pool || [10, 20, 30, 40, 50, 60];
    if (Math.random() < 0.5) {
      return { kind: 'tokens', amount: amounts[Math.floor(Math.random() * amounts.length)] };
    }
    const pool = CARDS.filter(c => c.released && (c.freq === 'C' || c.freq === 'U'));
    return { kind: 'card', idx: pool[Math.floor(Math.random() * pool.length)].idx };
  }

  // Les cases de remplissage sont tirées et leurs vignettes chargées À L'AVANCE (dès
  // l'arrivée sur la page, puis re-tirées après chaque défilement) : attendre le
  // chargement de ~28 vignettes au clic retardait le départ de la caisse d'une bonne
  // seconde. Au clic il ne reste que la carte gagnée à charger, et le ruban part
  // tout de suite (dos de carte en attendant, cf. drawReelItem).
  let boxFillers = null, unkFillers = null, unkFillersFrom = null;
  function prepareFillers() {
    boxFillers = Array.from({ length: FILLERS + 4 }, () => fillerItem());
    const miss = kit().unknown && kit().unknown.missing;
    unkFillersFrom = miss && miss.length ? miss : null;
    unkFillers = unkFillersFrom ? Array.from({ length: FILLERS + 4 }, () => fillerItem(unkFillersFrom)) : null;
    loadCardImages([...boxFillers, ...(unkFillers || [])].filter(o => o.kind === 'card').map(o => o.idx));
  }

  function buildReel(reward, miss) {
    // La carte gagnée fait partie du vivier : quand il n'en restait qu'une à découvrir,
    // l'exclure faisait apparaître une seconde carte étrangère dans le ruban.
    if (miss && (!miss.length || !miss.includes(reward.card))) {
      miss = miss.concat(reward.card);
    }
    // cases préparées si elles viennent du même vivier, sinon tirage immédiat
    const pre = miss ? (unkFillers && unkFillersFrom === (kit().unknown && kit().unknown.missing) ? unkFillers : null)
      : boxFillers;
    const fill = (i) => (pre ? pre[i] : fillerItem(miss));
    const items = [];
    for (let i = 0; i < FILLERS; i++) items.push(fill(i));
    reelStop = items.length;
    items.push(reward.kind === 'tokens'
      ? { kind: 'tokens', amount: reward.amount }
      : { kind: 'card', idx: reward.card });
    for (let i = 0; i < 4; i++) items.push(fill(FILLERS + i));  // remplit à droite
    reel = items;
    // la prochaine caisse se prépare en tâche de fond (après le rendu de celle-ci)
    setTimeout(prepareFillers, 0);
    return items.filter(o => o.kind === 'card').map(o => o.idx);
  }

  function drawReelItem(o, x, y) {
    if (o.kind === 'card') {
      const im = cardImages[o.idx] || cardBack;
      ctx.drawImage(im, Math.round(x), Math.round(y), CW, CH);
      return;
    }
    ctx.fillStyle = cssCol(Gfx.col('green_2'));
    ctx.fillRect(Math.round(x), Math.round(y), ITEM_W, REEL_H);
    ctx.fillStyle = cssCol(Gfx.col('green_1'));
    ctx.fillRect(Math.round(x) + 1, Math.round(y) + 1, ITEM_W - 2, REEL_H - 2);
    ctx.drawImage(token, Math.round(x + ITEM_W / 2 - 9), Math.round(y + 14), 18, 18);
    fonts.nokia.draw(ctx, String(o.amount), x + ITEM_W / 2, y + 36, 0xFFFFFF, 0);
  }

  function drawReel() {
    // décélération : 1-(1-t)^3, la caisse ralentit franchement sur la fin
    const t = boxPhase === 'spin'
      ? Math.min(1, (performance.now() - boxT0) / spinMs) : 1;
    const ease = 1 - Math.pow(1 - t, 3);
    const target = reelStop * ITEM_PITCH;
    const off = ease * target;

    // Le fond de la bande est peint plus haut, avant le buste : le défilement court donc
    // sur toute la largeur du module et passe derrière le renard.
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, REEL_Y, MCW, REEL_H);
    ctx.clip();
    // la case gagnante s'immobilise au centre de la zone dégagée, pas du module
    const centre = FREE_W / 2 - ITEM_W / 2;
    for (let i = 0; i < reel.length; i++) {
      const x = centre + i * ITEM_PITCH - off;
      if (x > -ITEM_PITCH && x < MCW) drawReelItem(reel[i], x, REEL_Y);
    }
    // estompage vers la couleur de la bande, aux deux bouts
    const band = brighten(Gfx.col('green_0'), -25);
    const gl = ctx.createLinearGradient(0, 0, FADE_L, 0);
    gl.addColorStop(0, cssCol(band, 1));
    gl.addColorStop(1, cssCol(band, 0));
    ctx.fillStyle = gl;
    ctx.fillRect(0, REEL_Y, FADE_L, REEL_H);
    const gr = ctx.createLinearGradient(FADE_R0, 0, FADE_R1, 0);
    gr.addColorStop(0, cssCol(band, 0));
    gr.addColorStop(1, cssCol(band, 1));
    ctx.fillStyle = gr;
    ctx.fillRect(FADE_R0, REEL_Y, MCW - FADE_R0, REEL_H);
    ctx.restore();
  }

  function spin(reward) {
    boxPhase = 'spin';
    boxT0 = performance.now();
    spinMs = SPIN_MS + Math.random() * SPIN_JITTER;
    const step = () => {
      if (boxPhase !== 'spin') return;
      const t = (performance.now() - boxT0) / spinMs;
      render();
      if (t < 1) requestAnimationFrame(step);
      else {
        boxPhase = 'done';
        // la réplique n'apparaît qu'une fois le lot arrêté sous le repère
        if (pendingGain) { sayKit(pendingGain); pendingGain = null; }
        render();
      }
    };
    requestAnimationFrame(step);
  }

  // réplique du coffre : sarcastique ou sympathique selon le lot
  function rewardText(r) {
    if (!r) return null;
    if (r.kind === 'tokens') {
      return kitText(pick(r.amount >= kitHighMin() ? KIT_TOKENS_HIGH : KIT_TOKENS_LOW),
        { amount: fmt(r.amount) });
    }
    const c = CARDS[r.card != null ? r.card : r.idx];
    return kitText(pick(c && c.freq === 'U' ? KIT_CARD_HIGH : KIT_CARD_LOW),
      { card: c ? (c.fullName || c.name) : '' });
  }
  let pendingGain = null;   // réplique à dire quand le défilement s'arrête

  function drawKitsune(n) {
    const bust = foxes[n].bust;
    boxButton = unknownButton = null;
    ctx.save();
    ctx.translate(SIDE, 0);
    ctx.fillStyle = cssCol(Gfx.col('green_0'));
    ctx.fillRect(0, 0, MCW, MCH);
    ctx.fillStyle = cssCol(brighten(Gfx.col('green_0'), -10));
    ctx.fillRect(0, 0, MCW, HEAD_H);
    // bandeau du défilement : pleine largeur et tracé AVANT le buste, donc il passe
    // derrière lui — c'est ainsi que sont faits les bandeaux de la Boutique et de la
    // Tombola sur la page Cartes.
    if (n === 0) {
      ctx.fillRect(0, BAND_Y, MCW, BAND_H);
      ctx.fillStyle = cssCol(brighten(Gfx.col('green_0'), -25));
      ctx.fillRect(0, REEL_Y, MCW, REEL_H);
      if (reel.length) drawReel();       // avant le buste, donc derrière lui
    }
    // buste ancré en bas à droite, comme Serpentin et Loterine sur la page Cartes
    ctx.drawImage(bust, MCW - bust.width - KITSUNE_DX[n], MCH - bust.height + KITSUNE_DY);
    fonts.upheavel.draw(ctx, t('Les coffres de Kitsune'), MCW * 0.5, 2,
      brighten(Gfx.col('green_0'), 50), 0);


    const k = kit();
    const cx = FREE_W / 2;
    const pale = brighten(Gfx.col('green_0'), 50);

    // ligne 1 : le coffre du jour
    fonts.nokia.draw(ctx, t('Coffre du jour'), ROW_LABEL_X + 2, ROW_Y[0] + 2, 0xFFFFFF, -1);
    if (k.box.claimed) {
      // une fois ouvert il n'y a plus rien à cliquer : le bouton cède la place au mot
      fonts.nokia.draw(ctx, t('ouvert'), ROW_BTN_CX, ROW_Y[0] + 2, pale, 0);
      boxButton = null;
    } else {
      boxButton = drawButton(t('ouvrir'), ROW_BTN_CX, ROW_Y[0],
        kitHover === 1 && !kitBusy, KIT_BTN_W);
    }
    fonts.f04b03.draw(ctx, HINTS[0], ROW_LABEL_X + 2, ROW_Y[0] + ROW_HINT_DY, HINT_COL, -1);

    // ligne 2 : la carte inconnue, avec son prix juste avant le bouton (cf. Boutique)
    fonts.nokia.draw(ctx, t('Carte inconnue'), ROW_LABEL_X + 2, ROW_Y[1] + 2, 0xFFFFFF, -1);
    if (k.unknown.available) {
      const price = fmt(k.unknown.cost);
      fonts.nokia.draw(ctx, price, ROW_COST_X + 2, ROW_Y[1] + 2, 0xFFFFFF, -1);
      ctx.save();
      ctx.globalAlpha = 0.8;
      ctx.drawImage(token, ROW_COST_X + fonts.nokia.measure(price) + 6, ROW_Y[1] + 2);
      ctx.restore();
    } else if (k.unknown.left === 0) {
      // collection bouclée : le compteur « x/80 » n'aurait plus aucun sens
      fonts.nokia.draw(ctx, t('complet'), ROW_COST_X + 2, ROW_Y[1] + 2, pale, -1);
    } else {
      fonts.nokia.draw(ctx, `${k.unknown.known}/${k.unknown.min}`,
        ROW_COST_X + 2, ROW_Y[1] + 2, pale, -1);
    }
    unknownButton = drawButton(t('acheter'), ROW_BTN_CX, ROW_Y[1],
      kitHover === 2 && !kitBusy, KIT_BTN_W);
    fonts.f04b03.draw(ctx, HINTS[1], ROW_LABEL_X + 2, ROW_Y[1] + ROW_HINT_DY, HINT_COL, -1);

    if (!reel.length) drawWrapped(t('Ouvre le coffre du jour.'), cx, REEL_Y + 26, REEL_W - 10, pale);
    // repère central, par-dessus le buste pour rester lisible
    ctx.fillStyle = cssCol(0xFFDD55);
    ctx.fillRect(FREE_W / 2 - 1, REEL_Y - 3, 2, 4);
    ctx.fillRect(FREE_W / 2 - 1, REEL_Y + REEL_H - 1, 2, 4);

    // le gain s'annonce en bulle, comme une réplique de Mephistouf
    if (boxPhase === 'done' && gain) {
      drawBubble(gain.segments, 8, KIT_GAIN_Y, FREE_W - 16, gain.t0);
    }
    /* Messages d'état, calés sur le bas du contenu. Le bouton disparaissant une fois le
       coffre pris, ces lignes ne peuvent plus venir d'un clic : elles sont déduites de
       l'état, et un message ponctuel (erreur serveur, achat réussi) les remplace. */
    if (kitMsg) {
      const lh = fonts.nokia.height + 2;
      fonts.nokia.draw(ctx, kitMsg, cx, KIT_MSG_BOTTOM - lh,
        kitMsgErr ? 0xFF5555 : 0xFFFFFF, 0);
    }
    ctx.restore();
  }

  function render() {
    ctx.fillStyle = cssCol(Gfx.col('green_0'));
    ctx.fillRect(0, 0, W, H);
    if (section === 0) drawTokens();
    else if (section === 1) drawCards();
    else drawKitsune(section - 2);
    drawSideMenu();
  }

  // ---- souris : coordonnées natives (le canvas est affiché x2)
  function toNative(e) {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
  }
  function inBox(p, b) {
    return b && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
  }

  function slotAt(p) {
    if (cardPhase !== 'pick') return -1;
    if (Math.abs(p.y - CARDS_Y) > CH / 2) return -1;
    for (let i = 0; i < 5; i++) {
      if (Math.abs(p.x - SIDE - slotX(i)) <= CW / 2) return i;
    }
    return -1;
  }

  canvas.addEventListener('mousemove', (e) => {
    mouse = toNative(e);
    const h = section === 0 && !busy && !data.claimed && inBox(mouse, claimButton);
    if (h !== hoverClaim) { hoverClaim = h; render(); }
    let over = h;
    if (section === 1) {
      const sl = slotAt(mouse);
      if (sl !== cardHover) { cardHover = sl; render(); }
      over = over || sl >= 0 || (!cardBusy && inBox(mouse, cardButton));
    }
    if (section === 2) {
      const kh = inBox(mouse, boxButton) ? 1 : (inBox(mouse, unknownButton) ? 2 : 0);
      if (kh !== kitHover) { kitHover = kh; render(); }
      over = over || (kh > 0 && !kitBusy);
    }
    canvas.style.cursor = (over || (mouse.x < SIDE && mouse.y < SECTIONS.length * SIDE))
      ? 'pointer' : 'default';
  });
  canvas.addEventListener('mouseleave', () => {
    mouse = null;
    if (hoverClaim || cardHover >= 0 || kitHover) {
      hoverClaim = false; cardHover = -1; kitHover = 0; render();
    }
  });

  canvas.addEventListener('click', async (e) => {
    const p = toNative(e);
    if (p.x < SIDE) {
      const id = Math.floor(p.y / SIDE);
      if (id >= 0 && id < SECTIONS.length && id !== section) {
        section = id; msg = ''; hoverClaim = false;
        startFlash(id);
        render();
      }
      return;
    }

    if (section === 1) {
      // bouton « récupérer » : lance la séquence, sans rien demander au serveur —
      // la carte n'est tirée qu'au moment du choix
      if (cardPhase === 'idle' && !cardBusy && inBox(p, cardButton)) {
        cardBusy = true; cardMsg = '';
        await loadCardImages(data.cards.pool);
        cardBusy = false;
        cardAnim('flip', PHASES.flip);
        return;
      }
      const sl = slotAt(p);
      if (sl < 0 || cardBusy) return;
      cardBusy = true; cardMsg = ''; cardHover = -1; render();
      try {
        const r = await api('/bonus/cards/pick', { method: 'POST', body: { slot: sl } });
        if (r.error) {
          // 'already' : un autre onglet a choisi avant — on s'aligne sur le serveur
          cardMsg = r.error === 'already'
            ? t('Carte déjà récupérée aujourd\'hui.') : t('Erreur serveur.');
          if (r.cards) { data.cards = r.cards; await loadCardImages(r.cards.order || []); restoreCards(); }
          render();
        } else {
          cardOrder = r.order; cardSlot = r.slot;
          data.cards.claimed = true; data.cards.order = r.order;
          data.cards.slot = r.slot; data.cards.card = r.card;
          await loadCardImages(r.order);
          cardAnim('flipPicked', PHASES.flipPicked);
        }
      } catch (err) {
        cardMsg = t('Connexion perdue.'); render();
      } finally { cardBusy = false; }
      return;
    }

    if (section === 2) {
      if (kitBusy) return;
      const k = kit();
      if (inBox(p, boxButton)) {
        // boxButton est null dès que le coffre est pris : inutile de re-tester ici
        kitBusy = true; setKitMsg(''); render();
        try {
          const r = await api('/bonus/box', { method: 'POST' });
          if (r.error) {
            if (r.kitsune) data.kitsune = r.kitsune;
            setKitMsg(r.error === 'already' ? t('Coffre déjà ouvert aujourd\'hui.') : t('Erreur serveur.'));
          } else {
            data.kitsune.box.claimed = true;
            data.kitsune.box.reward = r.reward;
            if (r.tokens != null) { data.tokens = r.tokens; setTokens(r.tokens); }
            pendingGain = rewardText(r.reward);
            loadCardImages(buildReel(r.reward));   // sans attendre : la caisse part aussitôt
            spin(r.reward);
          }
        } catch (e) { setKitMsg(t('Connexion perdue.')); }
        finally { kitBusy = false; }
        return;
      }
      if (inBox(p, unknownButton)) {
        if (!k.unknown.available) {
          setKitMsg(k.unknown.left === 0 ? t('Collection déjà complète.')
            : t('Il faut %1 cartes différentes.', k.unknown.min));
          return;
        }
        kitBusy = true; setKitMsg(''); render();
        try {
          const r = await api('/bonus/unknown', { method: 'POST' });
          if (r.error) {
            setKitMsg(r.error === 'no_tokens' ? t('Pas assez de jetons.')
              : r.error === 'complete' ? t('Collection déjà complète.')
              : r.error === 'too_few' ? t('Il faut %1 cartes différentes.', k.unknown.min)
              : t('Erreur serveur.'));
          } else {
            // vivier du ruban : la liste d'avant l'achat, r.kitsune l'ayant déjà amputée
            const miss = (k.unknown && k.unknown.missing) || [];
            data.kitsune = r.kitsune;
            data.tokens = r.tokens; setTokens(r.tokens);
            const c = CARDS[r.card];
            // même mise en scène que le coffre. On ne touche pas au lot du coffre,
            // sinon son annonce et celle de l'achat se doublonneraient.
            pendingGain = kitText(pick(KIT_UNKNOWN),
              { card: c ? (c.fullName || c.name) : '', amount: fmt(r.cost) });
            const rw = { kind: 'card', card: r.card };
            loadCardImages(buildReel(rw, miss));
            spin(rw);
          }
        } catch (e) { setKitMsg(t('Connexion perdue.')); }
        finally { kitBusy = false; render(); }
        return;
      }
      return;
    }

    if (section !== 0 || busy || data.claimed || !inBox(p, claimButton)) return;
    busy = true; msg = ''; render();
    try {
      const r = await api('/bonus/claim', { method: 'POST' });
      if (r.error) {
        // 'already' : un autre onglet a réclamé avant — on s'aligne sur le serveur
        msg = r.error === 'already' ? t('Bonus déjà réclamé aujourd\'hui.') : t('Erreur serveur.');
        if (r.amount != null) { data.claimed = true; data.amount = r.amount; }
        if (r.tokens != null) { data.tokens = r.tokens; setTokens(r.tokens); }
      } else {
        data.claimed = true; data.amount = r.amount;
        data.tokens = r.tokens; data.nextIn = r.nextIn;
        setTokens(r.tokens);
        reveal = 0;
        const step = () => {
          reveal += 0.08;
          render();
          if (reveal < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }
    } catch (err) {
      msg = t('Connexion perdue.');
    } finally {
      busy = false; render();
    }
  });

  // compte à rebours : une mise à jour par minute suffit
  setInterval(() => {
    if (data.nextIn != null && data.nextIn > 0) { data.nextIn -= 60; if (section === 0) render(); }
  }, 60000);

  reveal = 1;
  // bonus en cartes déjà pris aujourd'hui : on remonte l'état final directement
  if (data.cards && data.cards.claimed) {
    restoreCards();
    loadCardImages(data.cards.order || []).then(render);
  } else if (data.cards) {
    // sinon on précharge les cinq cartes du jour : elles s'affichent avant tout clic
    loadCardImages(data.cards.pool).then(render);
  }
  // cases du coffre et de la carte inconnue prêtes avant le premier clic
  {
    prepareFillers();
  }
  // coffre déjà ouvert aujourd'hui : on remonte le lot sans rejouer le défilement
  {
    const r = data.kitsune && data.kitsune.box && data.kitsune.box.reward;
    if (r) {
      reel = [r.kind === 'tokens'
        ? { kind: 'tokens', amount: r.amount } : { kind: 'card', idx: r.card }];
      reelStop = 0;
      boxPhase = 'done';
      gain = { segments: rewardText(r), t0: 0 };   // déjà ouvert : bulle posée, sans animation
      if (r.kind === 'card') loadCardImages([r.card]).then(render);
    }
  }
  render();
}

main();
