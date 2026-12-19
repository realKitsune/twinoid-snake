// Shell commun du site Snake : bannière, menu, cadre, login
// Racine du jeu : vide sur snake.kitsune.ovh, '/snake' sur l'ancienne adresse.
export const BASE = location.pathname.startsWith('/snake/') ? '/snake' : '';
export const API = BASE + '/api';

/* Version de publication, lue dans le nom du dossier js-<hash>/ que fabrique
   bust_cache.py. Les images gardent une URL stable, et l'origine ne renvoie pas de
   Cache-Control : le navigateur conserve donc sa copie sans revalider, et purger
   Cloudflare n'y change rien. Suffixer les images qui changent avec `?v=` leur donne
   une URL neuve à chaque publication. Réservé aux visuels réellement modifiables
   (illustrations de cartes non sorties) : le reste des assets ne bouge jamais. */
export const ASSET_V = (import.meta.url.match(/\/js-([0-9a-f]{8})\//) || [, 'dev'])[1];
import { buildTidBar, fillTidBar, setTidTokens, t, LANG, langLinkHtml, wireLangLinks } from './tidbar.js';

// pastilles de fruit menu_N_0.gif (loc/fr) : 0=ARENE 1=QUETES 2=ENCYCLOPEFRUIT 3=CLASSEMENT
// 4=FORUM 5=CARTES 6=INSCRIPTION 7=TOURNOI 8=BONUS — seul le fruit (16px de gauche) est utilisé,
// le libellé est rendu en texte.
// La page Forum du jeu d'origine est remplacée par Bonus. Le bouton 8 est fabriqué par
// snake-server/make_menu_bonus.py à partir du gabarit de FORUM ; la pastille de fruit
// reste celle du Forum en attendant une icône dédiée.
// label = texte du bouton ; gl/gr = marges mesurées sur le gif entre la
// pastille de fruit (16px) et le cadre rouge, et après le cadre (largeur totale identique).
// Le TOURNOI est retiré du menu (inscriptions suspendues) mais sa page /tournoi reste
// servie ; AIDE récupère sa pastille de framboise (menu_7).
const MENU = [
  { id: 'arene',         img: 0, href: './',             label: 'ARENE',          gl: 4, gr: 2 },
  { id: 'quetes',        img: 1, href: 'quetes',         label: 'QUETES',         gl: 0, gr: 2 },
  { id: 'encyclopefruit',img: 2, href: 'encyclopefruit', label: 'ENCYCLOPEFRUIT', gl: 2, gr: 0 },
  { id: 'classement',    img: 3, href: 'classement',     label: 'CLASSEMENT',     gl: 4, gr: 2 },
  { id: 'cartes',        img: 5, href: 'cartes',         label: 'CARTES',         gl: 2, gr: 2 },
  { id: 'bonus',         img: 8, href: 'bonus',          label: 'BONUS',          gl: 2, gr: 2 },
  { id: 'aide',          img: 7, href: 'aide',           label: 'AIDE',           gl: 2, gr: 2 },
];

export function buildShell(current) {
  // Le bandeau est construit au plus tôt par un petit module inline de chaque page
  // (avant que le gros graphe de modules de la page — moteur, données — soit chargé) :
  // si c'est déjà fait, on ne le reconstruit pas, on rend juste la zone de contenu.
  const done = document.getElementById('content');
  if (done) {
    if (current !== undefined) {
      document.querySelectorAll('#menu a').forEach((a, i) => a.classList.toggle('on', MENU[i].id === current));
    }
    return done;
  }
  buildTidBar('snake');               // barre Twinoid, tout en haut de la page
  const all = document.createElement('div');
  all.id = 'all';
  // Menu : pastille de fruit découpée dans menu_N_0.gif (16px de large) + libellé en
  // texte (police 04b03 16px, cadre = text-shadow, voir #menu en CSS). États : rouge
  // (normal), vert .on (page courante), orange au survol.
  const menuHtml = MENU.map(m => `<a href="${m.href}" class="${m.id === current ? 'on' : ''}"
      ><span class="ico" style="background-image:url(img/loc/fr/menu_${m.img}_0.gif?v=${ASSET_V})"></span
      ><span class="lbl" style="margin:0 ${m.gr}px 0 ${m.gl}px">${t(m.label)}</span></a>`).join('');
  all.innerHTML = `
    <div id="head">
      <div id="tokens-badge" hidden>
        <a id="admin-link" href="gestion">${t('Gestion')}</a>
      </div>
      <div id="menu" class="${LANG}">${menuHtml}</div>
    </div>
    <div id="main-top"></div>
    <div id="main-mid"><div id="content"></div></div>
    <div id="main-bot"></div>`;
  document.body.appendChild(all);
  // le bandeau de pied vit hors de la colonne de 900 px : il court d'un bord à
  // l'autre de la fenêtre, comme sur le site d'origine
  const foot = document.createElement('div');
  foot.id = 'footer';
  foot.innerHTML = `<p>Snake — ${t('code originel')} <a href="https://motion-twin.com" target="_blank">Motion Twin</a> — ${t('portage par')} <a href="https://kitsune.ovh/">Kitsune</a></p>`;
  document.body.appendChild(foot);
  return document.getElementById('content');
}

// Compteur de jetons : dans la barre Twinoid (l'ancien badge du bandeau ne porte
// plus que le lien d'administration, visible de l'admin seul).
export function setTokens(n) { setTidTokens(n); }

// Lien d'administration, à la place du « Aller sur Muxxu » d'origine.
// L'affichage est cosmétique : les routes /admin/* revérifient l'identité côté
// serveur. Le drapeau vient de /me (uid 0 ou droits users.rights).
export function setAdmin(isAdmin) {
  const link = document.getElementById('admin-link');
  const badge = document.getElementById('tokens-badge');
  if (!link) return;
  if (badge) badge.hidden = !isAdmin;
  // page courante : le lien passe au jaune, comme sur les portages Fever et Intrusion
  link.classList.toggle('on', /\/gestion(\.html)?$/.test(location.pathname));
}

async function doLogout() {
  try { await fetch(API + '/logout', { method: 'POST', credentials: 'same-origin', cache: 'no-store' }); } catch (_) {}
  location.reload();
}
// profil reçu de /me : jetons, lien admin, pied de page et barre Twinoid
function applyMe(me) {
  setTokens(me.tokens);
  setAdmin(!!me.admin);
  setLoggedIn();
  fillTidBar({ login: me.login || me.name, tokens: me.tokens, avatar: me.avatar, siteAdmin: !!me.siteAdmin },
    { settingsHref: null, onLogout: doLogout });
}

// (la déconnexion est dans la barre du haut ; le pied de page n'a plus de lien — les
// gardes ci-dessous ne font plus rien mais les appelants restent valides)
export function setLoggedIn() {
  const sep = document.getElementById('logout-sep');
  if (sep) sep.hidden = false;
  const link = document.getElementById('logout-link');
  if (link && !link._wired) {
    link._wired = true;
    link.addEventListener('click', async (e) => {
      e.preventDefault();
      try { await fetch(API + '/logout', { method: 'POST', credentials: 'same-origin', cache: 'no-store' }); } catch (_) {}
      location.reload();
    });
  }
}

export async function api(path, opts = {}) {
  const r = await fetch(API + path, {
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    cache: 'no-store',   // jamais de cache navigateur : /me doit refléter les cartes utilisées
    ...opts,
    body: opts.body != null ? JSON.stringify(opts.body) : undefined,
  });
  if (r.status === 401) throw { notLogged: true };
  return r.json();
}

// Retourne le profil, ou affiche l'écran de connexion et résout après login.
// Pages consultables sans compte (Aide) : affiche le badge de jetons, le lien admin
// et « déconnexion » si une session existe, sans imposer l'écran de connexion.
export async function optionalLogin() {
  try {
    const me = await api('/me');
    applyMe(me);
    return me;
  } catch (e) {
    if (!e.notLogged) console.error(e);
    fillTidBar(null, { loginHref: './' });
    return null;
  }
}

export async function requireLogin(content) {
  try {
    const me = await api('/me');
    applyMe(me);
    return me;
  } catch (e) {
    if (!e.notLogged) throw e;
    fillTidBar(null, { loginHref: './' });
    return new Promise(resolve => {
      let mode = 'login';   // 'login' | 'register'
      const REG_ERR = {
        missing: t('Tous les champs sont requis.'),
        bad_username: t("Nom d'utilisateur invalide (3–20 caractères : lettres, chiffres, . _ -)."),
        bad_email: t('Adresse e-mail invalide.'),
        bad_password: t('Mot de passe trop court (8 caractères minimum).'),
        exists: t('Ce nom ou cet e-mail est déjà utilisé.'),
        server: t('Erreur serveur, réessaie.'),
      };
      const submit = async () => {
        const isReg = mode === 'register';
        const username = document.getElementById('lg-user').value;
        const password = document.getElementById('lg-pass').value;
        const err = document.getElementById('lg-err');
        err.textContent = '';
        const body = { username, password };
        if (isReg) body.email = document.getElementById('lg-mail').value || '';
        const r = await fetch(API + (isReg ? '/register' : '/login'), {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin', cache: 'no-store',
          body: JSON.stringify(body),
        });
        if (r.ok) {
          content.innerHTML = '';
          const me = await api('/me');
          applyMe(me);
          resolve(me);
        } else {
          const j = await r.json().catch(() => ({}));
          err.textContent = isReg ? (REG_ERR[j.error] || 'Inscription impossible.') : 'Identifiants invalides';
        }
      };
      const render = () => {
        const isReg = mode === 'register';
        content.innerHTML = `
          <div class="login-bg">
          <div id="login-box" class="${isReg ? 'is-register' : ''}">
            <h2>${t(isReg ? 'Inscription' : 'Connexion')}</h2>
            <p>${t(isReg
              ? 'Cree ton compte pour jouer a Snake.'
              : 'Connecte-toi pour jouer a Snake.')}</p>
            <input type="text" id="lg-user" placeholder="${t(isReg ? "Nom d'utilisateur" : 'Login')}" autocomplete="username">
            <input type="password" id="lg-pass" placeholder="${t('Mot de passe')}" autocomplete="${isReg ? 'new-password' : 'current-password'}">
            ${isReg ? `<input type="email" id="lg-mail" placeholder="${t('Adresse e-mail')}" autocomplete="email">` : ''}
            <button id="lg-btn">${t(isReg ? "S'inscrire" : "Entrer dans l'arène")}</button>
            <button id="lg-toggle" class="lg-alt">${t(isReg ? '← J\'ai déjà un compte' : 'Créer un compte')}</button>
            ${isReg ? '' : `<button id="lg-help" class="lg-alt">${t("C'est quoi Snake ?")}</button><p class="lg-lang">${langLinkHtml()}</p>`}
            <div class="err" id="lg-err"></div>
          </div>
          </div>`;
        document.getElementById('lg-btn').addEventListener('click', submit);
        const help = document.getElementById('lg-help');
        if (help) help.addEventListener('click', () => { location.href = 'aide'; });
        wireLangLinks(content);
        document.getElementById('lg-toggle').addEventListener('click', () => {
          mode = isReg ? 'login' : 'register';
          render();
        });
        content.querySelectorAll('input').forEach(i =>
          i.addEventListener('keydown', ev => { if (ev.key === 'Enter') submit(); }));
      };
      render();
    });
  }
}

export function fmtNum(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}
