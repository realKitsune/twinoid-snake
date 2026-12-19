// Page Aide : présentation du jeu et des règles, dans l'esprit des pages Aide
// d'Intrusion et de Fever (panneaux thématiques + crédits), en HTML simple.
import { buildShell, optionalLogin, api, ASSET_V } from '../site.js';
import { LANG } from '../tidbar.js';
import { CARDS } from '../data.js';

const NB_CARDS = CARDS.filter(c => c.released).length;

const fruit = (n) => `<span class="fruit" style="background-image:url(img/loc/fr/menu_${n}_0.gif?v=${ASSET_V})"></span>`;

const content = buildShell('aide');
optionalLogin();   // badge de jetons si connecté, page lisible sinon
const EN_HTML = `
<div class="aide-wrap">

  <div class="aide-panel">
    <h2>${fruit(0)}How it works</h2>
    <p>You steer a snake around the arena: eat the <b>fruits</b> that grow there to score
    points. The longer and faster your snake, the riskier it gets — touching your own tail is fatal.</p>
    <p>The <b>frutibar</b> (at the top) slowly empties: every fruit eaten refills it. When it is
    empty, fruits stop appearing. Your <b>shield</b> absorbs the occasional tail bite; it
    recharges slowly.</p>
    <p>Every game earns <b>tokens</b>: <span class="num cfg-per10k">5</span> tokens per
    <span class="num">10,000</span> points, plus a <span class="num cfg-per100k">50</span> bonus for every
    <span class="num">100,000</span>. It can also beat your <b>record</b>, shown in the ranking.</p>
  </div>

  <div class="aide-panel">
    <h2>${fruit(1)}Controls</h2>
    <table class="aide-table">
      <tr><th>Action</th><th>Control</th></tr>
      <tr><td>Steer the snake</td><td>your choice (panel at the start of the game):
        <b>mouse</b>, <b>keyboard A</b> (arrows = absolute direction) or
        <b>keyboard B</b> (<kbd>←</kbd>/<kbd>→</kbd> to turn)</td></tr>
      <tr><td>Turbo</td><td><kbd>Space</kbd> (or hold the click in mouse mode)</td></tr>
      <tr><td>Use a card</td><td><kbd>A</kbd> <kbd>Z</kbd> <kbd>E</kbd> <kbd>R</kbd> <kbd>T</kbd> <kbd>Y</kbd>, in hand order</td></tr>
      <tr><td>Pause</td><td><kbd>Esc</kbd> or <kbd>P</kbd></td></tr>
    </table>
    <p>Some cards activate by themselves: their effect is permanent as long as they are face up.</p>
  </div>

  <div class="aide-panel">
    <h2>${fruit(5)}Cards</h2>
    <p>Before each game, build your hand: up to <span class="num">6</span> cards, for a total of
    <span class="num">6</span> <b>mojo</b> points at most. A card you play is <b>spent until
    midnight</b> — duplicates in your collection let you play the same card again the same day.</p>
    <p>The game has <span class="num">${NB_CARDS}</span> cards to collect, in three rarities:
    <b>common</b>, <b>uncommon</b> and <b>rare</b>. To grow your collection, head to the Cards page:
    the <b>Shop</b> (a card for <span class="num">50</span> tokens, a 10-card booster for
    <span class="num">460</span>), the <b>Lottery</b> (ticket for <span class="num">10</span> tokens,
    drawn every night), and the <b>Bazaar</b> where Mephistouf buys your cards back — haggle, but not too much.</p>
  </div>

  <div class="aide-panel">
    <h2>${fruit(2)}The Encyclopefruit</h2>
    <p>Every fruit species you eat is recorded in the <b>Encyclopefruit</b>. The more you eat of a
    species, the more levels it gains (at <span class="num">3</span>, <span class="num">17</span>,
    <span class="num">50</span>, <span class="num">100</span> then <span class="num">500</span>
    fruits eaten) and the more of its entry is revealed. Hundreds of species are waiting to be
    discovered; some only appear with the right cards in hand.</p>
  </div>

  <div class="aide-panel">
    <h2>${fruit(8)}Tokens and bonuses</h2>
    <p><b>Tokens</b> are shared by all the games on the site. Every day, the Bonus page offers:
    a batch of <span class="num cfg-bonus-min">20</span> to <span class="num cfg-bonus-max">200</span> tokens, a card to pick
    among the <b>five cards of the day</b>, and <b>Kitsune's chest</b> (tokens or a card). Kitsune
    can also dig up a <b>card you don't have yet</b>, for a price that grows with your collection.</p>
    <p><b>Quests</b> reward lasting feats: keep an eye on their page.</p>
  </div>

  <div class="aide-credits">
    <p><b>Original code:</b> <a href="https://motion-twin.com" target="_blank" rel="noopener">Motion Twin</a>.</p>
    <p>All graphics come from the original game and remain the property of Motion Twin.</p>
    <p><b>JavaScript port:</b> <a href="https://kitsune.ovh/">Kitsune</a>, with Claude.</p>
    <p><b>Source code:</b> <a href="https://github.com/realKitsune/twinoid-snake" target="_blank" rel="noopener">GitHub</a></p>
  </div>

</div>`;
const FR_HTML = `
<div class="aide-wrap">

  <div class="aide-panel">
    <h2>${fruit(0)}Principe</h2>
    <p>Vous dirigez un serpent dans l'arène : mangez les <b>fruits</b> qui y poussent pour
    marquer des points. Plus votre serpent est long et rapide, plus c'est risqué — tout
    contact avec votre propre queue est fatal.</p>
    <p>La <b>frutibarre</b> (en haut) se vide peu à peu : chaque fruit mangé la remplit.
    À zéro, les fruits cessent d'apparaître. Votre <b>bouclier</b> encaisse une morsure
    de queue de temps en temps ; il se recharge lentement.</p>
    <p>Chaque partie rapporte des <b>jetons</b> : <span class="num cfg-per10k">5</span> jetons par tranche de
    <span class="num">10 000</span> points, plus un bonus de <span class="num cfg-per100k">50</span> à chaque
    tranche de <span class="num">100 000</span>. Et peut battre votre <b>record</b>, visible au classement.</p>
  </div>

  <div class="aide-panel">
    <h2>${fruit(1)}Commandes</h2>
    <table class="aide-table">
      <tr><th>Action</th><th>Commande</th></tr>
      <tr><td>Diriger le serpent</td><td>au choix (panneau en début de partie) :
        <b>souris</b>, <b>clavier A</b> (flèches = direction absolue) ou
        <b>clavier B</b> (<kbd>←</kbd>/<kbd>→</kbd> pour tourner)</td></tr>
      <tr><td>Turbo</td><td><kbd>Espace</kbd> (ou clic maintenu en mode souris)</td></tr>
      <tr><td>Utiliser une carte</td><td><kbd>A</kbd> <kbd>Z</kbd> <kbd>E</kbd> <kbd>R</kbd> <kbd>T</kbd> <kbd>Y</kbd>, dans l'ordre de la main</td></tr>
      <tr><td>Pause</td><td><kbd>Échap</kbd> ou <kbd>P</kbd></td></tr>
    </table>
    <p>Certaines cartes s'activent d'elles-mêmes : leur effet est permanent tant
    qu'elles sont face visible.</p>
  </div>

  <div class="aide-panel">
    <h2>${fruit(5)}Les cartes</h2>
    <p>Avant chaque partie, composez votre main : jusqu'à <span class="num">6</span> cartes,
    pour un total de <span class="num">6</span> points de <b>mojo</b> au maximum. Une carte
    jouée est <b>épuisée jusqu'à minuit</b> — les doublons de votre collection permettent
    de rejouer la même carte le jour même.</p>
    <p>Le jeu compte <span class="num">${NB_CARDS}</span> cartes à collectionner, en trois
    raretés : <b>commune</b>, <b>normale</b> et <b>rare</b>. Pour agrandir
    votre collection, direction la page Cartes : la <b>Boutique</b> (carte à
    <span class="num">50</span> jetons, booster de 10 à <span class="num">460</span>),
    la <b>Tombola</b> (ticket à <span class="num">10</span> jetons, tirage chaque nuit),
    et le <b>Bazar</b> où Mephistouf rachète vos cartes — négociez, mais pas trop.</p>
  </div>

  <div class="aide-panel">
    <h2>${fruit(2)}L'encyclopéfruit</h2>
    <p>Chaque espèce de fruit mangée s'inscrit dans l'<b>encyclopéfruit</b>. À force d'en
    manger, l'espèce gagne des niveaux (à <span class="num">3</span>, <span class="num">17</span>,
    <span class="num">50</span>, <span class="num">100</span> puis <span class="num">500</span>
    fruits avalés) et révèle sa fiche. Des centaines d'espèces sont à découvrir, certaines
    n'apparaissent qu'avec les bonnes cartes en main.</p>
  </div>

  <div class="aide-panel">
    <h2>${fruit(8)}Jetons et bonus</h2>
    <p>Les <b>jetons</b> sont communs aux jeux du site. Chaque jour, la page Bonus offre :
    un lot de <span class="num cfg-bonus-min">20</span> à <span class="num cfg-bonus-max">200</span> jetons, une carte à
    choisir parmi les <b>cinq cartes du jour</b>, et le <b>coffre de Kitsune</b> (jetons ou
    carte). Kitsune peut aussi vous dénicher une <b>carte inconnue</b> de votre collection,
    contre une somme qui grandit avec elle.</p>
    <p>Les <b>quêtes</b> récompensent les exploits durables : gardez un œil sur leur page.</p>
  </div>

  <div class="aide-credits">
    <p><b>Code originel :</b> <a href="https://motion-twin.com" target="_blank" rel="noopener">Motion Twin</a>.</p>
    <p>Tous les éléments graphiques sont tirés du jeu d'origine et restent la propriété
    de Motion Twin.</p>
    <p><b>Portage JavaScript :</b> <a href="https://kitsune.ovh/">Kitsune</a>, avec Claude.</p>
    <p><b>Code source :</b> <a href="https://github.com/realKitsune/twinoid-snake" target="_blank" rel="noopener">GitHub</a></p>
  </div>

</div>`;
content.innerHTML = LANG === 'en' ? EN_HTML : FR_HTML;

// Les montants réglables en administration (jetons de partie, bonus quotidien) sont
// relus du serveur : le texte garde ses valeurs d'origine si l'appel échoue.
api('/public-config').then((c) => {
  const put = (cls, v) => {
    if (v == null) return;
    content.querySelectorAll('.' + cls).forEach(el => { el.textContent = v; });
  };
  put('cfg-per10k', c.tokensPer10k);
  put('cfg-per100k', c.tokensPer100k);
  put('cfg-bonus-min', c.bonusMin);
  put('cfg-bonus-max', c.bonusMax);
}).catch(() => {});
