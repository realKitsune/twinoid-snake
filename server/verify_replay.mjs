// Vérification d'un score par rejeu de la partie enregistrée.
//
//   node verify_replay.mjs <id de partie>
//
// La partie est entièrement déterministe : même graine, mêmes cartes et mêmes
// entrées clavier redonnent le même déroulement. Le serveur rejoue donc
// l'enregistrement et compare le score obtenu à celui annoncé par le client.
// Le résultat sort en JSON sur la sortie standard.
import { createCanvas, loadImage, Image } from 'canvas';
import fs from 'fs';
import pg from 'pg';

const GAME_ID = parseInt(process.argv[2] || '0', 10);
const MAX_FRAMES = 400000;          // garde-fou : ~2 h de jeu à 60 images/s

// --- le moteur du jeu s'attend à un navigateur : on lui en donne le strict minimum
global.Image = Image;
global.requestAnimationFrame = () => 0;   // pas de boucle automatique : update() manuel
global.cancelAnimationFrame = () => {};
global.performance = { now: () => Date.now() };
const mk = (t) => ({
  tagName: t, style: {}, children: [],
  classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
    toggle(c, v) { v ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } },
  appendChild(c) { this.children.push(c); return c; }, removeChild() {}, remove() {},
  addEventListener() {}, removeEventListener() {},
  querySelector() { return mk('div'); },
  getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 420 }; },
  set innerHTML(v) {}, get innerHTML() { return ''; }, set textContent(v) {},
});
global.window = { addEventListener() {}, removeEventListener() {} };
global.document = {
  createElement: (t) => (t === 'canvas' ? createCanvas(800, 420) : mk(t)),
  getElementById: () => mk('div'), querySelector: () => mk('div'),
};
global.location = { reload() {}, pathname: '/', href: '', search: '', hostname: 'snake.kitsune.ovh' };
process.chdir(decodeURIComponent(new URL('../web', import.meta.url).pathname));

function out(o) { process.stdout.write(JSON.stringify(o)); process.exit(0); }

// DATABASE_URL : environnement d'abord, sinon server/.env
let DBURL = process.env.DATABASE_URL;
if (!DBURL) {
  const env = fs.readFileSync(decodeURIComponent(new URL('./.env', import.meta.url).pathname), 'utf8');
  DBURL = env.split('\n').find(l => l.startsWith('DATABASE_URL=')).slice('DATABASE_URL='.length).trim();
}
const client = new pg.Client(DBURL);
await client.connect();
const r = await client.query('SELECT id, uid, score, cards, seed, record FROM mt_snake_games WHERE id=$1', [GAME_ID]);
await client.end();
if (r.rowCount === 0) out({ id: GAME_ID, error: 'partie introuvable' });
const row = r.rows[0];
if (!row.record || !row.record.length) out({ id: GAME_ID, error: 'aucun enregistrement' });
const record = Uint8Array.from(row.record);

const B = new URL('../web/js/game/', import.meta.url).href;
const { initGfx } = await import(B + 'gfx.js');
await initGfx();
const { BitmapFont } = await import(B + 'bitmapfont.js');
const fonts = {};
for (const n of ['04b03', 'nokia', 'upheavel']) {
  const img = await loadImage(`font/${n}.png`);
  fonts[n === '04b03' ? 'f04b03' : n] = new BitmapFont(img, JSON.parse(fs.readFileSync(`font/${n}.json`, 'utf8')));
}
const { Game } = await import(B + 'game.js');
const { CARDS } = await import('../web/js/data.js');

const canvas = createCanvas(800, 420);
canvas.parentElement = mk('div');
canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 420 });

let replayed = null, frames = 0, err = null, fruti = null, frutiMax = null, game = null;
try {
  game = new Game(canvas, mk('div'), {
    id: row.id, seed: row.seed, cards: row.cards.map(i => CARDS[i].id),
    fonts, intro: false, replay: record,
  });
  while (frames < MAX_FRAMES && game.action === 'play') { game.update(); frames++; }
  replayed = game.score;
  fruti = game.frutipowerMax ? game.frutipower / game.frutipowerMax : null;
  frutiMax = game.frutipowerMax ? game.gameLog.frutipowerMax / game.frutipowerMax : null;
  if (process.env.DIAG) {
    console.error('  images rejouées :', frames, '| action finale :', game.action);
    console.error('  record :', record.length, 'octets, consommés :', game.replayIndex,
      '(' + Math.round(game.replayIndex / record.length * 100) + ' %)');
    console.error('  longueur du serpent :', Math.round(game.snake.length),
      '| frutipower :', Math.round(game.frutipower), '| fruits à l\'écran :', game.fruits.length);
  }
} catch (e) { err = String(e && e.message || e); }

out({ id: row.id, uid: row.uid, stored: row.score, replayed, frames, error: err,
  // frutibarre à la mort et maximum atteint (0..1) : la quête Brouette lit frutiMax
  fruti, frutiMax, fruits: game && game.gameLog ? game.gameLog.fruits : [],
  ok: err == null && replayed === row.score });
