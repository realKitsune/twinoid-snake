import { buildShell, requireLogin, api } from '../site.js';
import { t } from '../tidbar.js';
import { CARDS_DIR } from '../data.js';

// quest/src/Main.hx : grille 4x2 (XMAX=4, YMAX=2) de vignettes 102x94 rendues x2.
// L'objectif s'affiche en 04b03 (majuscules, sans accents — Lang.killLatin).
const XMAX = 4, YMAX = 2;
// largeur de retour à la ligne calée sur les coupures observées dans le jeu d'origine
// (« DEPASSER 20000 »/« POINTS... », « OBTENIR UN SCORE »/« EXACT... ») : 186 ≤ W < 192.
const WRAP_W = 188;
const plain = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

// découpe le texte à la largeur de la vignette (comme TextField.wordWrap) en mesurant dans
// la vraie police ; on pose ensuite des <br> explicites pour que le bloc se dimensionne à
// sa plus longue ligne (max-content) et soit centré, lignes alignées à gauche (align=-1).
function wrapLines(text, maxW, measure) {
  const words = text.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (measure(t) > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}
const esc = (s) => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

async function main() {
  const content = buildShell('quetes');
  await requireLogin(content);
  const { list } = await api('/quests');

  // mesure dans la police 04b03 (chargée) via un canvas hors écran
  try { await document.fonts.load("16px 'Snake04b03'"); } catch (e) { /* fallback si indispo */ }
  const mctx = document.createElement('canvas').getContext('2d');
  mctx.font = "16px 'Snake04b03'";
  const measure = (t) => mctx.measureText(t).width;

  // Vig(data._list.shift()) : cases remplies ligne par ligne ; au-delà de la liste,
  // data est vide -> vignette « verrouillée » (fond gris, frame 1).
  const cells = [];
  for (let i = 0; i < XMAX * YMAX; i++) {
    const q = list[i];
    if (!q) { cells.push('<div class="quest-cell locked"></div>'); continue; }
    const lines = wrapLines(plain(t(q.desc)), WRAP_W, measure).map(esc).join('<br>');
    cells.push(`
      <div class="quest-cell${q.success ? ' done' : ''}">
        <img class="q-card" src="${CARDS_DIR}/card_${q.card}.png" alt="${q.cardName}">
        ${q.tokens ? `<div class="q-tokens"><img src="img/ui_token.png" alt="jetons">+${q.tokens}</div>` : ''}
        ${q.success ? `<div class="q-success">${t('Quête réussie!')}</div>` : ''}
        <div class="q-desc"><span>${lines}</span></div>
      </div>`);
  }

  content.innerHTML = `<div class="quest-grid">${cells.join('')}</div>`;
}
main().catch(e => console.error(e));
