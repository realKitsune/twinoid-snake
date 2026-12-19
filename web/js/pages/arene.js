import { buildShell, requireLogin, api } from '../site.js';
import { t } from '../tidbar.js';
import { CARDS, CARDS_DIR } from '../data.js';
import { initGfx, Gfx } from '../game/gfx.js';
import { loadFonts } from '../game/bitmapfont.js';
import { Game, MARGIN } from '../game/game.js';
// échappement HTML des textes venant du serveur (pseudos)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
import { LoadingBox } from '../game/panel.js';

const MAX_MOJO = 6;
const MAX_HAND = 6;

let FONTS = null;

// Rendu de la boîte mojo sur canvas avec les VRAIES polices du jeu (MojoBox.hx) :
// « mojo restant » = nokia 8 (0xFFBBBB), le nombre = upheavel (teinté magenta par le
// ColorMatrixFilter du source), « jouer » = nokia 16 (green_2). Le cadre 76x62 est
// affiché x2. Un glyphe dessiné à l'échelle s vaut s px écran par pixel de fonte.
function drawFont(ctx, font, text, cx, cy, color, scale, glow) {
  const w = font.measure(text) * scale, h = font.height * scale;
  ctx.save();
  ctx.translate(Math.round(cx - w / 2), Math.round(cy - h / 2));
  ctx.scale(scale, scale);
  if (glow != null) {
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      font.draw(ctx, text, dx, dy, glow, -1);
    }
  }
  font.draw(ctx, text, 0, 0, color, -1);
  ctx.restore();
}
function renderMojoBox(canvas, ready, num, over) {
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;
  ctx.setTransform(2, 0, 0, 2, 0, 0);           // cadre natif 76x62 -> 152x124
  const green0 = Gfx.col('green_0'), green2 = Gfx.col('green_2');
  if (ready) {
    // « jouer » : nokia taille 16 (atlas x2), vert green_2, lueur green_0
    drawFont(ctx, FONTS.nokia, t('jouer'), 76 * 0.5, 34, green2, 2, green0);
  } else {
    // libellé et nombre de la MÊME couleur, sans contour (le ColorMatrixFilter du
    // source teinte tout le bloc : 0xFFBBBB -> 0xFFBBFF, sauf « en trop » où il est levé)
    const col = num < 0 ? 0xFFBBBB : 0xFFBBFF;
    const label = num < 0 ? t('mojo en trop') : t('mojo restant');
    drawFont(ctx, FONTS.nokia, label, 76 * 0.5, 12, col, 1);
    drawFont(ctx, FONTS.upheavel, String(Math.abs(num)), 76 * 0.5, 38, col, 2);
  }
}

async function main() {
  const content = buildShell('arene');
  const me = await requireLogin(content);
  [, FONTS] = await Promise.all([initGfx(), loadFonts()]);

  content.innerHTML = `<div id="stage"></div>`;
  const stageEl = document.getElementById('stage');
  // ?replay=<id> : on rejoue une partie enregistrée au lieu d'ouvrir la sélection de cartes
  const replayId = new URLSearchParams(location.search).get('replay');
  if (replayId) startReplay(stageEl, replayId);
  else showBrowser(stageEl, me);
}

function showBrowser(root, me) {
  const hand = []; // array of card objects (idx-based, from me.cards)
  const ownedByIdx = {};
  me.cards.forEach(c => {
    (ownedByIdx[c.idx] = ownedByIdx[c.idx] || []).push(c);
  });

  function mojoTotal() { return hand.reduce((s, c) => s + CARDS[c.idx].mojo, 0); }
  function isTrainingOnly() { return hand.length === 1 && CARDS[hand[0].idx].id === 'TRAINING'; }
  function canPlay() {
    if (hand.length === 0) return false;
    if (isTrainingOnly()) return true;
    return mojoTotal() === MAX_MOJO;
  }

  let hoverDesc = null; // description affichée dans la bande claire (survol/sélection)
  let hoverDim = false; // texte atténué (carte épuisée : « ...utilisable à minuit »)
  let catScroll = 0;    // position de défilement du catalogue, conservée entre les rendus
  let busy = false;     // pendant une animation on ignore les clics
  // Lang.BROWSER_MIDNIGHT : affiché au survol d'une carte épuisée pour la journée
  const MIDNIGHT = t('Cette carte sera de nouveau utilisable à minuit.');

  // clone volant qui glisse d'un rectangle écran vers un élément cible (repère
  // .browser-box), puis se supprime — cache la cible le temps du vol (HandCard.moveTo)
  function slideClone(fromRect, targetEl, src) {
    const box = document.querySelector('.browser-box');
    if (!box || !targetEl) return;
    const brect = box.getBoundingClientRect();
    const trect = targetEl.getBoundingClientRect();
    const clone = document.createElement('div');
    clone.className = 'fly-card';
    clone.innerHTML = `<img src="${src}">`;
    clone.style.left = (fromRect.left - brect.left) + 'px';
    clone.style.top = (fromRect.top - brect.top) + 'px';
    box.appendChild(clone);
    targetEl.style.visibility = 'hidden';
    void clone.offsetWidth;   // commit la position de départ avant d'animer (sinon saut instantané)
    clone.style.transition = 'left .32s ease, top .32s ease';
    clone.style.left = (trect.left - brect.left) + 'px';
    clone.style.top = (trect.top - brect.top) + 'px';
    const done = () => { clone.remove(); targetEl.style.visibility = ''; };
    clone.addEventListener('transitionend', done, { once: true });
    setTimeout(done, 450);   // filet de sécurité si transitionend ne se déclenche pas
  }

  // Browser.initFade/updateFade : au lancement, le fond passe à green_1 et chaque carte
  // de la main glisse vers son emplacement d'arène (Game.getCardPos(id) x2), avant la
  // bascule sur l'écran de jeu — où les cartes sont déjà à ces positions (transition nette).
  function playWithSlide() {
    if (busy) return;
    busy = true;
    const box = document.querySelector('.browser-box');
    const idxList = hand.map(c => c.idx);
    if (!box) { startGame(root, idxList); return; }
    const brect = box.getBoundingClientRect();
    const cards = [...document.getElementById('hand-row').children];

    const fade = document.createElement('div');
    fade.className = 'browser-fade';
    box.appendChild(fade);
    for (const id of ['cat-strip', 'mojo-box', 'desc-band']) {
      const e = document.getElementById(id);
      if (e) { e.style.transition = 'opacity .4s ease'; e.style.opacity = '0'; }
    }
    requestAnimationFrame(() => { fade.style.opacity = '1'; });

    cards.forEach((cardEl, i) => {
      const r = cardEl.getBoundingClientRect();
      cardEl.style.visibility = 'hidden';
      const clone = document.createElement('div');
      clone.className = 'fly-card';
      // structure retournable : la carte se retourne face cachée en volant (moveToGamePos)
      clone.innerHTML = `<div class="cardface">
        <div class="cf-front">${cardEl.innerHTML}</div><div class="cf-back"></div></div>`;
      clone.style.left = (r.left - brect.left) + 'px';
      clone.style.top = (r.top - brect.top) + 'px';
      box.appendChild(clone);
      const tx = i < 3 ? 12 : 702, ty = 12 + (i % 3) * 136;   // Game.getCardPos(id) x2
      void clone.offsetWidth;   // commit la position de départ avant d'animer (chaque clone)
      clone.style.transition = 'left .7s cubic-bezier(.4,0,.2,1), top .7s cubic-bezier(.4,0,.2,1)';
      clone.style.left = tx + 'px';
      clone.style.top = ty + 'px';
      clone.classList.add('toback');
    });
    setTimeout(() => startGame(root, idxList), 720);
  }

  function render() {
    // on mémorise la position du catalogue avant de reconstruire le DOM, pour ne pas
    // renvoyer la liste au début à chaque sélection/désélection
    const prevStrip = document.getElementById('cat-strip');
    if (prevStrip) catScroll = prevStrip.scrollLeft;
    const total = mojoTotal();
    const groups = Object.keys(ownedByIdx).map(k => parseInt(k)).sort((a, b) => CARDS[b].mojo - CARDS[a].mojo || a - b);
    // Structure calquée sur le Flash : browser.png est UNE image de fond 400x210
    // (affichée x2), sur laquelle les zones sont posées en absolu aux coordonnées
    // du source Haxe : Nav.HEIGHT=72 (catalogue), bande de description en 72..94,
    // main + boîte mojo à getHandY()=109. Tout est x2 ici.
    // Ordre de superposition repris de Browser.initBg() : le décor du bas (bgf2, DP_FG)
    // passe sous les cartes, tandis que la bordure de feuillage du haut (bgf, DP_INTER)
    // les recouvre sur les côtés.
    root.innerHTML = `
      <div class="browser-box">
        <div class="scene-front"></div>
        <div class="cat-strip" id="cat-strip"><div class="cat-inner" id="card-pool"></div></div>
        <div class="desc-band" id="desc-band"></div>
        <div class="play-row">
          <div class="mojo-box" id="mojo-box"></div>
          <div class="hand-row" id="hand-row"></div>
        </div>
        <div class="leaves-top"></div>
      </div>
    `;
    const descBand = document.getElementById('desc-band');
    const TUTO = t('Choisissez vos cartes pour un total de %1 points de mojo.', MAX_MOJO);
    // le texte est mis dans un span à largeur limitée : les descriptions à 2 phrases
    // passent sur 2 lignes (centrées verticalement dans la bande), comme le wordWrap Flash
    const showDesc = (str, dim = false) => {
      hoverDesc = str; hoverDim = !!str && dim;
      descBand.innerHTML = '';
      const span = document.createElement('span');
      span.className = 'desc-txt';
      span.textContent = str || TUTO;
      descBand.appendChild(span);
      descBand.classList.toggle('dim', hoverDim);
    };
    showDesc(hoverDesc, hoverDim);

    const handRow = document.getElementById('hand-row');
    hand.forEach((owned, hi) => {
      const c = CARDS[owned.idx];
      const el = document.createElement('div');
      el.className = 'card-item hand-card';
      el.innerHTML = `<img class="art" src="${CARDS_DIR}/card_${c.idx}.png">`;
      el.addEventListener('mouseenter', () => showDesc(c.desc.replace(/<br\/?>/g, '\n')));
      el.addEventListener('mouseleave', () => showDesc(null));
      el.addEventListener('click', () => { hand.splice(hi, 1); render(); });
      handRow.appendChild(el);
    });

    // le catalogue défile horizontalement (comme Nav.updateScroll du Flash)
    const strip = document.getElementById('cat-strip');
    strip.addEventListener('wheel', (e) => {
      if (strip.scrollWidth <= strip.clientWidth) return;
      e.preventDefault();
      strip.scrollLeft += e.deltaY + e.deltaX;
    }, { passive: false });

    const mojoBox = document.getElementById('mojo-box');
    const ready = isTrainingOnly() || total === MAX_MOJO;
    mojoBox.classList.toggle('ready', ready);
    // signed : négatif = « mojo en trop » (MojoBox.setValue), sinon mojo restant
    const num = MAX_MOJO - total;
    mojoBox.innerHTML = `<canvas class="mojo-canvas" width="152" height="124"></canvas>`;
    renderMojoBox(mojoBox.querySelector('.mojo-canvas'), ready, num, false);
    if (ready) mojoBox.addEventListener('click', () => playWithSlide());

    const pool = document.getElementById('card-pool');
    for (const idx of groups) {
      const c = CARDS[idx];
      const owned = ownedByIdx[idx];
      const inHandCount = hand.filter(h => h.idx === idx).length;
      const availableOwned = owned.filter(o => o.available).length;   // pas utilisées aujourd'hui
      const remaining = availableOwned - inHandCount;                 // encore jouables maintenant
      const usedUp = availableOwned === 0;                            // toutes utilisées aujourd'hui
      const avail = remaining > 0;
      const el = document.createElement('div');
      // grisée dès qu'il n'en reste plus à jouer (utilisées OU toutes en main)
      el.className = 'card-item' + (avail ? '' : ' unavailable');
      // le compteur affiche la quantité RESTANTE (Nav : displayCopies décroît à chaque sélection)
      el.innerHTML = `<img class="art" src="${CARDS_DIR}/card_${c.idx}.png">
        ${remaining > 1 ? `<div class="cnt">x${remaining}</div>` : ''}`;
      // survol : « ...utilisable à minuit » (atténué) seulement si épuisée par l'USAGE ;
      // sinon (copies simplement en main) on garde la description de la carte
      el.addEventListener('mouseenter', () => usedUp
        ? showDesc(MIDNIGHT, true)
        : showDesc(c.desc.replace(/<br\/?>/g, '\n')));
      el.addEventListener('mouseleave', () => showDesc(null));
      if (avail) {
        el.addEventListener('click', () => {
          if (busy) return;
          // Card.getHandMax : TRAINING -> main de 1, PICK_AXE/BOUNTY -> 3, sinon 6
          const ids = hand.map(h => CARDS[h.idx].id).concat(c.id);
          const maxHand = ids.includes('TRAINING') ? 1
            : (ids.some(id => id === 'PICK_AXE' || id === 'BOUNTY') ? 3 : MAX_HAND);
          if (hand.length >= maxHand) return;
          if (!c.multi && hand.some(h => h.idx === idx)) return;
          const from = el.getBoundingClientRect();   // position de départ (catalogue)
          hand.push({ idx });
          render();
          // la carte ajoutée est la dernière de la main : on l'y fait glisser
          const hr = document.getElementById('hand-row');
          slideClone(from, hr.children[hand.length - 1], `${CARDS_DIR}/card_${idx}.png`);
        });
      }
      pool.appendChild(el);
    }
    // restaure la position de défilement du catalogue (bornée à la nouvelle largeur)
    strip.scrollLeft = catScroll;
  }
  render();
}

async function startGame(root, idxList) {
  // écran de jeu construit tout de suite pour afficher la boîte de chargement dessus
  root.innerHTML = `
    <div id="game-wrap">
      <div class="canvas-wrap">
        <canvas id="game-canvas" width="800" height="420"></canvas>
        <div id="cards-layer"></div>
        <div id="hud-layer"></div>
      </div>
    </div>`;
  const canvas = document.getElementById('game-canvas');
  const hudLayer = document.getElementById('hud-layer');
  const cardsLayer = document.getElementById('cards-layer');
  const ctx = canvas.getContext('2d');

  // les cartes ont glissé à leur place face cachée : on les pose tout de suite
  // (dos visible), elles seront reliées au moteur puis retournées à l'intro
  const cardEls = idxList.map((idx, i) => {
    const el = document.createElement('div');
    el.className = 'game-card flipped';
    el.style.left = (i < 3 ? 12 : 702) + 'px';
    el.style.top = (12 + (i % 3) * 136) + 'px';
    el.innerHTML = `
      <div class="cardface">
        <div class="cf-front"><img src="${CARDS_DIR}/card_${idx}.png"></div>
        <div class="cf-back"></div>
      </div>
      <div class="cd-mask"></div>`;
    cardsLayer.appendChild(el);
    return el;
  });

  // boîte de chargement (Cs.getLoadingBox) animée pendant la requête /game/start
  const loader = new LoadingBox(FONTS);
  let loading = true, raf = 0;
  const drawLoader = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, 800, 420);
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    loader.update(); loader.render(ctx);
    if (loading) raf = requestAnimationFrame(drawLoader);
  };
  drawLoader();

  let res;
  try {
    res = await api('/game/start', { method: 'POST', body: { cards: idxList } });
  } catch (e) {
    loading = false; cancelAnimationFrame(raf);
    root.innerHTML = '<div class="loading">Erreur de connexion.</div>';
    return;
  }
  loading = false; cancelAnimationFrame(raf);
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, 800, 420);

  if (res.id == null || res.id < 0) {
    root.innerHTML = `<div class="loading">Impossible de lancer la partie (${res.id}).</div>
      <button class="play-btn" onclick="location.reload()">Retour</button>`;
    return;
  }

  // la main jouée vient du serveur (res.cards) : la Couronne y est déjà remplacée par
  // une carte à 1-2 mojo (effet CHRISTMAS), le reste est identique à la sélection
  const gameCards = Array.isArray(res.cards) ? res.cards : idxList;
  const cardTypes = gameCards.map(i => CARDS[i].id);
  const game = new Game(canvas, hudLayer, {
    id: res.id, seed: res.gid, cards: cardTypes, fonts: FONTS, intro: true,
    // à la mort, on estompe les cartes et le HUD HTML en même temps que le fondu
    // du canvas vers le fond du débriefing (Game.startExit)
    onExit: () => {
      for (const el of [cardsLayer, hudLayer]) {
        el.style.transition = 'opacity 1s ease-in';
        el.style.opacity = '0';
      }
    },
    // le débriefing est rendu dans le canvas (comme le Flash) ; il ne reste ici
    // qu'à faire disparaître les cartes et le HUD, qui sont en HTML
    onEnd: () => {
      cardsLayer.innerHTML = '';
      hudLayer.innerHTML = '';
    },
  });

  // on relie les cartes déjà posées (face cachée) au moteur ; l'intro les retournera
  game.cards.forEach((c, i) => {
    const el = cardEls[i];
    // recto = carte réellement jouée (met à jour l'image si la Couronne a été remplacée)
    const frontImg = el.querySelector('.cf-front img');
    if (frontImg) frontImg.src = `${CARDS_DIR}/card_${c.idx}.png`;
    el.title = c.data.desc.replace(/<br\/?>/g, '\n');
    // pastille de touche : seulement pour les cartes déclenchables (avec un temps de
    // recharge), en bas à droite, comme Card.setupAction() (centre natif 38,56)
    const key = c.data.time != null ? (['A', 'Z', 'E', 'R', 'T', 'Y'][i] || '') : '';
    if (key) {
      const k = document.createElement('div');
      k.className = 'key';
      k.textContent = key;
      k.style.display = 'none';   // caché tant que la carte n'est pas retournée face visible
      el.appendChild(k);
    }
    el.addEventListener('click', () => { if (game.gtimer >= 10) game.cardEvent.push(c); });
    const mask = el.querySelector('.cd-mask');
    const keyEl = el.querySelector('.key');
    let flagEl = null;
    const upd = () => {
      // carte usée non réutilisable (Card.flip, cdown == -1) : retournement + grisé
      el.classList.toggle('flipped', !c.active);
      // masque de recharge (Card.majDark) : voile noir qui recouvre le HAUT de la carte,
      // hauteur = fraction restante, donc il remonte progressivement pour disparaître
      const frac = c.cooldown > 0 && c.cooldownMax ? c.cooldown / c.cooldownMax : 0;
      mask.style.height = (frac * 100) + '%';
      // le badge de touche disparaît pendant la recharge et après le retournement
      if (keyEl) keyEl.style.display = (c.active && c.cooldown <= 0) ? '' : 'none';
      // Drapeau : compteur des points restants à marquer pour gagner le pari (Flag.majScore)
      if (c.flagActive) {
        if (!flagEl) { flagEl = document.createElement('div'); flagEl.className = 'flag-score'; el.appendChild(flagEl); }
        flagEl.textContent = String(Math.max(0, c.flagScore || 0));
        flagEl.style.display = '';
      } else if (flagEl) { flagEl.style.display = 'none'; }
    };
    const orig = c.update.bind(c);
    c.update = () => { orig(); upd(); };
    upd();
  });
}

// Relie une carte du moteur à sa vignette DOM (retournement, masque de recharge, badge
// de touche, compteur Drapeau). `interactive` = clics autorisés (faux en replay).
function wireCardDom(c, el, i, game, interactive) {
  el.title = c.data.desc.replace(/<br\/?>/g, '\n');
  const key = c.data.time != null ? (['A', 'Z', 'E', 'R', 'T', 'Y'][i] || '') : '';
  if (key) {
    const k = document.createElement('div');
    k.className = 'key'; k.textContent = key; k.style.display = 'none';
    el.appendChild(k);
  }
  if (interactive) el.addEventListener('click', () => { if (game.gtimer >= 10) game.cardEvent.push(c); });
  const mask = el.querySelector('.cd-mask');
  const keyEl = el.querySelector('.key');
  let flagEl = null;
  const upd = () => {
    el.classList.toggle('flipped', !c.active);
    const frac = c.cooldown > 0 && c.cooldownMax ? c.cooldown / c.cooldownMax : 0;
    mask.style.height = (frac * 100) + '%';
    if (keyEl) keyEl.style.display = (c.active && c.cooldown <= 0) ? '' : 'none';
    if (c.flagActive) {
      if (!flagEl) { flagEl = document.createElement('div'); flagEl.className = 'flag-score'; el.appendChild(flagEl); }
      flagEl.textContent = String(Math.max(0, c.flagScore || 0));
      flagEl.style.display = '';
    } else if (flagEl) { flagEl.style.display = 'none'; }
  };
  const orig = c.update.bind(c);
  c.update = () => { orig(); upd(); };
  upd();
}

// Rejeu d'une partie : récupère /replay/:id (seed + main + flux d'entrées), reconstruit la
// partie à l'identique (seed déterministe) et la déroule automatiquement, sans contrôles.
async function startReplay(root, id) {
  root.innerHTML = `
    <div id="game-wrap">
      <div class="canvas-wrap">
        <canvas id="game-canvas" width="800" height="420"></canvas>
        <div id="cards-layer"></div>
        <div id="hud-layer"></div>
        <div id="replay-banner"></div>
      </div>
    </div>`;
  const canvas = document.getElementById('game-canvas');
  const hudLayer = document.getElementById('hud-layer');
  const cardsLayer = document.getElementById('cards-layer');
  const banner = document.getElementById('replay-banner');
  const ctx = canvas.getContext('2d');

  // boîte de chargement animée pendant la requête
  const loader = new LoadingBox(FONTS);
  let loading = true, raf = 0;
  const drawLoader = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, 800, 420);
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    loader.update(); loader.render(ctx);
    if (loading) raf = requestAnimationFrame(drawLoader);
  };
  drawLoader();

  let res;
  try {
    res = await api('/replay/' + encodeURIComponent(id));
  } catch (e) {
    loading = false; cancelAnimationFrame(raf);
    root.innerHTML = `<div class="loading">Replay introuvable.</div>
      <button class="play-btn" onclick="location.href='classement'">Retour au classement</button>`;
    return;
  }
  loading = false; cancelAnimationFrame(raf);
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, 800, 420);

  // flux d'entrées : base64 -> Uint8Array
  const bin = atob(res.record);
  const record = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) record[i] = bin.charCodeAt(i);

  // bandeau REPLAY (nom du joueur + score) + retour
  const dateStr = res.date ? new Date(res.date).toLocaleDateString('fr-FR') : '';
  banner.innerHTML =
    `<span class="rb-rec">● REPLAY</span> `
    + `<b>${esc(res.name || '?')}</b> — ${Number(res.score).toLocaleString('fr-FR')} pts`
    + (dateStr ? ` · ${dateStr}` : '')
    + ` <a href="classement">← ${t('classement')}</a>`;

  // cartes de la partie rejouée, posées à leurs emplacements d'arène (face visible)
  const gameCards = Array.isArray(res.cards) ? res.cards : [];
  const cardTypes = gameCards.map(i => CARDS[i].id);
  const cardEls = gameCards.map((idx, i) => {
    const el = document.createElement('div');
    el.className = 'game-card';
    el.style.left = (i < 3 ? 12 : 702) + 'px';
    el.style.top = (12 + (i % 3) * 136) + 'px';
    el.innerHTML = `
      <div class="cardface">
        <div class="cf-front"><img src="${CARDS_DIR}/card_${idx}.png"></div>
        <div class="cf-back"></div>
      </div>
      <div class="cd-mask"></div>`;
    cardsLayer.appendChild(el);
    return el;
  });

  const game = new Game(canvas, hudLayer, {
    id: res.id, seed: res.seed, cards: cardTypes, fonts: FONTS, intro: false,
    replay: record, replayInfo: { name: res.name, score: res.score },
    onExit: () => {
      for (const el of [cardsLayer, hudLayer]) {
        el.style.transition = 'opacity 1s ease-in';
        el.style.opacity = '0';
      }
    },
    onEnd: () => { cardsLayer.innerHTML = ''; hudLayer.innerHTML = ''; },
  });
  // poignée de diagnostic : permet de comparer un rejeu navigateur au rejeu serveur
  window.__snakeReplay = game;

  game.cards.forEach((c, i) => wireCardDom(c, cardEls[i], i, game, false));
}

main().catch(e => console.error(e));
