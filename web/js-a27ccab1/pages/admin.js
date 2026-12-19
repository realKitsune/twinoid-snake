import { buildShell, requireLogin, api, fmtNum, ASSET_V } from '../site.js';
import { t } from '../tidbar.js';
import { CARDS } from '../data.js';
// échappement HTML des textes venant de la base (pseudos)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const MSG_HOLD = 4000;   // le message reste lisible au moins 3s avant de s'estomper
// recherche insensible à la casse et aux accents
const norm = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// même jeton que le badge du bandeau, collé à la valeur dans la colonne
const TOKEN_ICON = '<img class="tok-ico" src="img/ui_token.png" width="9" height="9" alt="">';
// cartes jamais sorties par Motion Twin (pas de rareté / pas dans les tirages)
const UNRELEASED = CARDS.filter(c => c.released === false);

async function main() {
  const content = buildShell(null);
  const me = await requireLogin(content);

  // drapeau venu de /me : uid 0 ou droits d'administration du jeu (users.rights)
  if (!me.admin) {
    content.innerHTML = `<h1 class="pagetitle">Administration</h1>
      <p class="admin-denied">${t("Cette page est réservée à l'administrateur.")}</p>`;
    return;
  }

  // la liste tient sur 15 lignes ; au-delà, une pagination apparaît sous le tableau
  const PAGE_SIZE = 15;
  let page = 0;
  let filter = '';
  let players = [];
  let msgText = '';
  let msgTimer = null;

  async function load() {
    const r = await api('/admin/players');
    players = r.players || [];
    render();
  }

  /* ---- réglages du jeu -------------------------------------------------------
     Panneau persistant : render() recrée tout le contenu à chaque frappe dans la
     recherche, on garde donc le même nœud DOM (les valeurs saisies survivent) et on
     le raccroche au passage. Pas d'accent dans les libellés : police 04b03. */
  let setBox = null;
  const SET_ERRS = {
    bad_bonus_range: 'bonus : min > max',
    bad_box_range: 'coffre : min > max',
  };
  function buildSettings(s, quests = []) {
    setBox = document.createElement('div');
    setBox.innerHTML = `
      <h2 class="admin-subtitle">${t('Reglages du jeu')}</h2>
      <div class="admin-settings">
        <fieldset><legend>${t('Bonus jetons du jour')}</legend>
          <label>min <input type="number" id="set-bonusMin" value="${s.bonusMin}" min="0" step="1"></label>
          <label>max <input type="number" id="set-bonusMax" value="${s.bonusMax}" min="0" step="1"></label>
        </fieldset>
        <fieldset><legend>${t('Coffre du jour : lot en jetons')}</legend>
          <label>min <input type="number" id="set-boxTokensMin" value="${s.boxTokensMin}" min="0" step="1"></label>
          <label>max <input type="number" id="set-boxTokensMax" value="${s.boxTokensMax}" min="0" step="1"></label>
        </fieldset>
        <fieldset><legend>${t('Raretes des 5 cartes du jour')}</legend>
          <label><input type="checkbox" id="set-rar-C"${s.cardRarities.C ? ' checked' : ''}> ${t('communes')}</label>
          <label><input type="checkbox" id="set-rar-U"${s.cardRarities.U ? ' checked' : ''}> ${t('normales')}</label>
          <label><input type="checkbox" id="set-rar-R"${s.cardRarities.R ? ' checked' : ''}> ${t('rares')}</label>
        </fieldset>
        <fieldset><legend>${t('Carte inconnue')}</legend>
          <label>${t('jetons par carte')}
            <input type="number" id="set-unknownCostPerCard" value="${s.unknownCostPerCard}" min="0" step="1"></label>
          <label>${t('cartes minimum')}
            <input type="number" id="set-unknownMinKnown" value="${s.unknownMinKnown}" min="0" step="1"></label>
        </fieldset>
        <fieldset><legend>${t('Bazar de Mephistouf')}</legend>
          <label>${t('cartes minimum')}
            <input type="number" id="set-bazarMinCards" value="${s.bazarMinCards}" min="0" step="1"></label>
        </fieldset>
        <fieldset><legend>${t('Jetons de fin de partie')}</legend>
          <label>${t('par 10 000 points')} <input type="number" id="set-tokensPer10k" value="${s.tokensPer10k}" min="0" step="1"></label>
          <label>${t('bonus par 100 000')} <input type="number" id="set-tokensPer100k" value="${s.tokensPer100k}" min="0" step="1"></label>
        </fieldset>
        <fieldset><legend>${t('Jetons par quete')}</legend>
          <div class="admin-set-quests">
          ${quests.slice().sort((a, b) => a.order - b.order).map(q2 => `
            <label title="${esc(t(q2.desc))}">n°${q2.order + 1}
              <input type="number" id="set-q${q2.id}" value="${(s.questTokens || [])[q2.id] != null ? s.questTokens[q2.id] : 0}" min="0" step="1"></label>`).join('')}
          </div>
        </fieldset>
        <div class="admin-set-act"><button type="button" id="set-save">${t('enregistrer')}</button>
          <span class="admin-set-msg" id="set-msg"></span></div>
      </div>`;
    setBox.querySelector('#set-save').addEventListener('click', saveSettings);
  }
  /* Le retour d'enregistrement s'affiche à côté du bouton, pas dans le message de la
     liste des joueurs (le panneau persiste, l'élément n'est jamais recréé). */
  let setMsgTimer = null;
  function setMsg(text) {
    const el = setBox.querySelector('#set-msg');
    el.textContent = text;
    el.classList.add('on');
    clearTimeout(setMsgTimer);
    setMsgTimer = setTimeout(() => el.classList.remove('on'), MSG_HOLD);
  }
  async function saveSettings() {
    const btn = setBox.querySelector('#set-save');
    const num = (id) => parseInt(setBox.querySelector('#' + id).value);
    const body = {
      bonusMin: num('set-bonusMin'), bonusMax: num('set-bonusMax'),
      boxTokensMin: num('set-boxTokensMin'), boxTokensMax: num('set-boxTokensMax'),
      unknownCostPerCard: num('set-unknownCostPerCard'),
      unknownMinKnown: num('set-unknownMinKnown'),
      bazarMinCards: num('set-bazarMinCards'),
      tokensPer10k: num('set-tokensPer10k'), tokensPer100k: num('set-tokensPer100k'),
      // tableau indexé par identifiant de quête (l'ordre d'affichage est différent)
      questTokens: (() => {
        const a = [];
        setBox.querySelectorAll('.admin-set-quests input').forEach(inp => {
          a[parseInt(inp.id.slice(5))] = parseInt(inp.value);
        });
        return a;
      })(),
      cardRarities: {
        C: setBox.querySelector('#set-rar-C').checked,
        U: setBox.querySelector('#set-rar-U').checked,
        R: setBox.querySelector('#set-rar-R').checked,
      },
    };
    btn.disabled = true;
    try {
      const r = await api('/admin/settings', { method: 'POST', body });
      setMsg(r.error ? t('erreur : %1', SET_ERRS[r.error] ? t(SET_ERRS[r.error]) : r.error) : t('reglages enregistres'));
    } finally { btn.disabled = false; }
  }

  /* Le message vit hors du DOM : render() recrée #admin-msg à chaque
     rafraîchissement, et c'est ce qui le faisait disparaître aussitôt affiché. */
  function paintMsg() {
    const el = document.getElementById('admin-msg');
    if (!el) return;
    el.textContent = msgText;
    el.classList.toggle('on', !!msgText);
  }

  function msg(text) {
    msgText = text;
    paintMsg();
    clearTimeout(msgTimer);
    msgTimer = setTimeout(() => { msgText = ''; paintMsg(); }, MSG_HOLD);
  }

  /* Petit modal de saisie : pré-rempli avec le solde actuel, la valeur saisie
     remplace le total (pas d'incrément) — valider sans rien changer ne fait rien. */
  function askTokens(player) {
    return new Promise(resolve => {
      const back = document.createElement('div');
      back.className = 'modal-back';
      back.innerHTML = `
        <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="mk-t">
          <h2 id="mk-t">${t('Jetons')}</h2>
          <p class="modal-sub">${esc(player.name)}<br>${t('solde actuel :')} <b>${fmtNum(player.tokens)}</b></p>
          <input type="number" id="mk-v" value="${player.tokens}" min="0" step="1">
          <p class="modal-hint">${t('la valeur saisie remplace le total')}</p>
          <div class="modal-act">
            <button id="mk-ok">${t('valider')}</button>
            <button id="mk-no" class="alt">${t('annuler')}</button>
          </div>
        </div>`;
      document.body.appendChild(back);

      const input = back.querySelector('#mk-v');

      function close(result) {
        document.removeEventListener('keydown', onKey);
        back.remove();
        resolve(result);
      }
      function accept() {
        const v = parseInt(input.value);
        if (!Number.isFinite(v) || v < 0) { input.classList.add('bad'); input.focus(); return; }
        close(v);
      }
      function onKey(e) {
        if (e.key === 'Escape') close(null);
        else if (e.key === 'Enter') accept();
      }

      back.querySelector('#mk-ok').addEventListener('click', accept);
      back.querySelector('#mk-no').addEventListener('click', () => close(null));
      back.addEventListener('mousedown', e => { if (e.target === back) close(null); });
      input.addEventListener('input', () => input.classList.remove('bad'));
      document.addEventListener('keydown', onKey);

      input.focus();
      input.select();
    });
  }

  /* Confirmation : liste ce qui va être effacé avant de valider. */
  function askConfirm(player) {
    return new Promise(resolve => {
      const back = document.createElement('div');
      back.className = 'modal-back';
      back.innerHTML = `
        <div class="modal-box wide" role="dialog" aria-modal="true" aria-labelledby="rz-t">
          <h2 id="rz-t">${t('Reset progression')}</h2>
          <p class="modal-sub">${esc(player.name)}</p>
          <ul class="modal-list">
            <li>${t('parties (%1), record (%2) et pokarans remis a zero', player.plays, fmtNum(player.best_score))}</li>
            <li>${t('collection (%1 cartes) remise a la main de depart', player.cards)}</li>
            <li>${t('encyclopefruit (%1) et quetes (%2) effacees', player.fruits, player.quests)}</li>
            <li>${t('historique des parties, replays, tickets de tombola,<br>bazar et tournoi du jour effaces')}</li>
          </ul>
          <p class="modal-hint">${t('Les jetons ne sont pas touches.<br>Cette action est irreversible.')}</p>
          <div class="modal-act">
            <button id="rz-ok">${t('remettre a zero')}</button>
            <button id="rz-no" class="alt">${t('annuler')}</button>
          </div>
        </div>`;
      document.body.appendChild(back);

      function close(result) {
        document.removeEventListener('keydown', onKey);
        back.remove();
        resolve(result);
      }
      function onKey(e) { if (e.key === 'Escape') close(null); }

      back.querySelector('#rz-ok').addEventListener('click', () => close(true));
      back.querySelector('#rz-no').addEventListener('click', () => close(null));
      back.addEventListener('mousedown', e => { if (e.target === back) close(null); });
      document.addEventListener('keydown', onKey);
      back.querySelector('#rz-no').focus();
    });
  }

  function render() {
    const q = norm(filter.trim());
    const found = players.map((p, i) => [p, i]).filter(([p]) => !q || norm(p.name).includes(q));
    const pageCount = Math.max(1, Math.ceil(found.length / PAGE_SIZE));
    if (page >= pageCount) page = pageCount - 1;       // la liste a pu raccourcir
    const shown = found.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    content.innerHTML = `
      <h1 class="admin-subtitle admin-title">${t('Liste des joueurs')}</h1>
      <div class="admin-search">
        <input type="search" id="adm-q" placeholder="${t('rechercher un joueur')}"
          value="${filter.replace(/"/g, '&quot;')}" autocomplete="off">
        ${q ? `<span>${t('%1 resultat(s) sur %2', found.length, players.length)}</span>` : ''}
      </div>
      <div class="admin-scroll">
        <table class="admin-table">
          <tr>
            <th class="c-name">${t('joueur')}</th>
            <th class="c-num c-rec">${t('record')}</th><th class="c-num c-par">${t('parties')}</th>
            <th class="c-num c-car">${t('cartes')}</th>
            <th class="c-num c-fru">${t('fruits')}</th>
            <!-- « quetes » sans accent : 04b03 n'a aucune lettre accentuée -->
            <th class="c-num c-que" title="${t('quêtes')}">${t('quetes')}</th>
            <th class="c-num c-jet">${t('jetons')}</th>
            <th class="c-act">${t('actions')}</th>
          </tr>
          ${shown.map(([p, i]) => `
            <tr data-i="${i}">
              <td class="c-name" title="${esc(p.name)}">${esc(p.name)}</td>
              <td class="c-num c-rec">${fmtNum(p.best_score)}</td>
              <td class="c-num c-par">${p.plays}</td>
              <td class="c-num c-car">${p.cards}</td>
              <td class="c-num c-fru">${p.fruits}</td>
              <td class="c-num c-que">${p.quests}</td>
              <td class="c-num c-jet tok">${fmtNum(p.tokens)}${TOKEN_ICON}</td>
              <td class="act">
                <div class="act-dd">
                  <button type="button" class="act-toggle">Actions ▾</button>
                  <div class="act-menu">
                    <button data-a="bazar" title="${t("Réactiver Mephistouf pour aujourd'hui")}">${t('Restaurer bazar')}</button>
                    <button data-a="cards" title="${t("Rendre jouables les cartes utilisées aujourd'hui")}">${t('Restaurer cartes')}</button>
                    <button data-a="draft" title="${t('Ouvrir le tournoi hors des heures (18h-20h)')}">${t('Ouvrir tournoi')}</button>
                    <button data-a="tok">${t('Modifier jetons')}</button>
                    <button data-a="reset" title="${t('Efface la progression (jetons conservés)')}">${t('Reset progression')}</button>
                  </div>
                </div>
              </td>
            </tr>`).join('') || `<tr><td colspan="8" class="c-name">${t('aucun joueur ne correspond')}</td></tr>`}
        </table>
      </div>
      ${pageCount > 1 ? `<div class="admin-pager">
        <button type="button" data-p="prev"${page === 0 ? ' disabled' : ''}>&lsaquo;</button>
        <span>${t('page %1 / %2 — %3 joueurs', page + 1, pageCount, found.length)}</span>
        <button type="button" data-p="next"${page >= pageCount - 1 ? ' disabled' : ''}>&rsaquo;</button>
      </div>` : ''}
      <div id="adm-set-slot"></div>
      <h2 class="admin-subtitle">${t('Cartes non sorties')}</h2>
      <div class="admin-unreleased">
        ${UNRELEASED.map(c => `
          <div class="unr-card" title="${c.fullName || c.name || c.id}">
            <img src="img/cards_full/card_${c.idx}.png?v=${ASSET_V}" alt="${c.id}">
            <div class="unr-id">${c.id}</div>
          </div>`).join('')}
      </div>
      <div id="admin-msg"></div>`;

    // le panneau des réglages est un nœud persistant : on le raccroche tel quel
    if (setBox) content.querySelector('#adm-set-slot').appendChild(setBox);

    content.querySelectorAll('button[data-a]').forEach(b => {
      b.addEventListener('click', async () => {
        const p = players[parseInt(b.closest('tr').dataset.i)];
        const uid = p.uid;

        if (b.dataset.a === 'tok') {
          const value = await askTokens(p);
          if (value === null) return;                 // annulé
          if (value === p.tokens) { msg(t('solde inchangé')); return; }
          b.disabled = true;
          try {
            const r = await api('/admin/tokens', { method: 'POST', body: { uid, value } });
            msg(r.error ? t('erreur : %1', r.error) : t('jetons de %1 mis à %2', p.name, fmtNum(r.tokens)));
            await load();
          } finally { b.disabled = false; }
          return;
        }

        if (b.dataset.a === 'reset') {
          if (!await askConfirm(p)) return;            // annulé
          b.disabled = true;
          try {
            const r = await api('/admin/reset', { method: 'POST', body: { uid } });
            msg(r.error ? t('erreur : %1', r.error)
              : t('progression de %1 remise à zéro (%2 cartes de départ rendues)', p.name, r.startCards));
            await load();
          } finally { b.disabled = false; }
          return;
        }

        b.disabled = true;
        try {
          if (b.dataset.a === 'bazar') {
            const r = await api('/admin/bazar', { method: 'POST', body: { uid } });
            msg(r.error ? t('erreur : %1', r.error)
              : t('Mephistouf est de retour (5 affaires, humeur au max)'));
          } else if (b.dataset.a === 'cards') {
            const r = await api('/admin/refresh-cards', { method: 'POST', body: { uid } });
            msg(r.error ? t('erreur : %1', r.error) : t('%1 carte(s) de nouveau jouable(s)', r.freed));
          } else {
            const r = await api('/admin/draft', { method: 'POST', body: { uid } });
            msg(r.error ? t('erreur : %1', r.error)
              : t('inscriptions au tournoi ouvertes (hors horaires)'));
          }
          await load();
        } finally { b.disabled = false; }
      });
    });

    // le champ est recréé à chaque rendu : on lui rend le focus et le curseur
    const qEl = document.getElementById('adm-q');
    if (qEl) {
      qEl.oninput = () => { filter = qEl.value; page = 0; render(); };
      if (filter) { qEl.focus(); qEl.setSelectionRange(qEl.value.length, qEl.value.length); }
    }

    content.querySelectorAll('button[data-p]').forEach(b => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        page += b.dataset.p === 'next' ? 1 : -1;
        render();
      });
    });

    // dropdown « Actions » : ouvre/ferme le menu, en fermant les autres
    content.querySelectorAll('.act-toggle').forEach(t => {
      t.addEventListener('click', (e) => {
        e.stopPropagation();
        const dd = t.closest('.act-dd');
        const open = dd.classList.contains('open');
        content.querySelectorAll('.act-dd.open').forEach(o => o.classList.remove('open'));
        if (!open) dd.classList.add('open');
      });
    });

    paintMsg();   // réinjecte le message en cours après le re-rendu
  }

  // clic hors d'un menu -> ferme les dropdowns ouverts (ajouté une seule fois)
  document.addEventListener('click', () => {
    content.querySelectorAll('.act-dd.open').forEach(o => o.classList.remove('open'));
  });

  const sr = await api('/admin/settings');
  if (sr && sr.settings) buildSettings(sr.settings, sr.quests || []);
  load();
}
main().catch(e => console.error(e));
