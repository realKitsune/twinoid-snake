// Snake (muxxu) — serveur de jeu
// Port 3001, relayé par le serveur web sous /api/
const express = require('express');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { rateLimit, clientIp } = require('./ratelimit');

const CARDS = JSON.parse(fs.readFileSync(path.join(__dirname, 'cards_final.json')));
const FRUITS = JSON.parse(fs.readFileSync(path.join(__dirname, 'fruits_final.json')));
const CARD_BY_ID = {};
CARDS.forEach(c => CARD_BY_ID[c.id] = c);
const RELEASED = CARDS.filter(c => c.released);
// Cartes qui peuvent être obtenues (drop, booster, loterie, draft, bazar).
// La carte Essai (TRAINING) est donnée à l'inscription et ne s'épuise jamais :
// elle ne doit jamais être droppée ni achetée.
const NON_DROPPABLE = new Set(['TRAINING']);
const DROPPABLE = RELEASED.filter(c => !NON_DROPPABLE.has(c.id));

// Charge les variables d'environnement depuis .env (non versionné) si présent — pas de
// dépendance dotenv : petit parseur maison. Les identifiants BDD ne sont PAS dans le code.
(function loadEnv() {
  try {
    const p = path.join(__dirname, '.env');
    if (!fs.existsSync(p)) return;
    for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch (e) { /* pas de .env */ }
})();
const DATABASE_URL = process.env.DATABASE_URL;
// Avatars partagés entre les jeux : dossier sur disque + URL publique qui le sert.
const AVATAR_DIR = process.env.AVATAR_DIR || path.join(__dirname, '..', 'avatars');
const AVATAR_URL = (process.env.AVATAR_URL || '/avatars').replace(/\/$/, '');
if (!DATABASE_URL) {
  console.error('DATABASE_URL manquant : copiez .env.example en .env et renseignez-le.');
  process.exit(1);
}
const pool = new Pool({ connectionString: DATABASE_URL });

// ===== Constantes de jeu (Data.hx / Cs.hx) =====
const MAX_MOJO = 6;
const MAX_HAND = 6;
const CARD_COST = 50;
const BOOSTER_COST = 460;
const TICKET_COST = 10;
const START_CARDS = ['TRAINING', 'MAGNET', 'CRYSTAL_BALL', 'WINDMILL_SMALL', 'POTION_BLUE', 'SCISSOR', 'HOURGLASS', 'SALT'];
// Bonus quotidien de jetons (page Bonus) : toute valeur de min à max possible (uniforme
// sur min..max-1) et max garde ~5,5 % de chances — mêmes règles que Fever. Les bornes
// sont réglables depuis la page d'administration (SET.bonusMin/bonusMax).
const BONUS_MAX_P = 0.055;
const EXPLIMIT = [3, 17, 50, 100, 500]; // niveaux encyclopéfruit
const POKARAN_GID = 47; // pokaran (rank 0)
// Quêtes. L'index dans ce tableau est l'identifiant stocké en base (mt_snake_quests.quest)
// et l'ordre des tests dans /game/end : ne pas le réordonner.
// `order` = position d'affichage, qui suit celle du jeu d'origine.
// tokens = jetons crédités en plus de la carte, à l'accomplissement (valeurs choisies
// dans l'ordre d'affichage `order` : 500, 1500, 1500, 3000, 2000, 4000, 1500)
const QUESTS = [
  { card: 'FEATHER',      order: 0, tokens: 150,  desc: "Dépasser 20000 points dans l'arène" },
  { card: 'TRONCONNEUSE', order: 2, tokens: 350, desc: "Découvrir 100 fruits dans l'Encyclopéfruit" },
  { card: 'TONGUE',       order: 1, tokens: 250, desc: "Dépasser 100000 points dans l'arène" },
  { card: 'LOUD_SPEAKER', order: 3, tokens: 1000, desc: 'Obtenir un score exact de 30000 points' },
  { card: 'RAINBOW',      order: 4, tokens: 800, desc: "Dépasser 300000 points dans l'arène" },
  { card: 'KAZOO',        order: 5, tokens: 2000, desc: "Découvrir 300 fruits dans l'Encyclopéfruit" },
  { card: 'BOUNTY',       order: 6, tokens: 1500, desc: 'Avaler 1000 Pokarans' },
  { card: 'BARROW',       order: 7, tokens: 800, desc: 'Atteindre une frutibar max de 80%' },
];
// Bazar (Data.hx)
// Prix par rareté, en unités d'origine (x BAZAR_PRICE_SCALE) : avg = prix moyen,
// spread = écart max en ± autour de la moyenne, discount = remise max que Mephistouf
// retranche une fois sur deux (et que « Plus cher » peut récupérer). Offres de départ
// visées à l'échelle 5 : commune 15-25, normale 40-80, rare 85-165.
const BAZAR_PRICES = {
  C: { avg: 5, spread: 0, discount: 2 },
  U: { avg: 15, spread: 1, discount: 6 },
  R: { avg: 30, spread: 3, discount: 10 },
};
const BAZAR_STARTING_MOODS = [0, 1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 6, 7];
const BAZAR_STARTING_DEALS = [1, 2, 2, 2, 2, 3, 3, 3, 4, 4, 5];
// cartes minimum pour entrer au bazar : réglable en administration (SET.bazarMinCards)
// Facteur appliqué à la fin du calcul, sur le prix comme sur les hausses : l'échelle
// d'origine (5/15/30) est dérisoire face aux jetons qui circulent ici. Multiplier à la
// fin plutôt que les moyennes conserve la forme de la distribution (écarts et remise
// négociable montent aussi du même facteur).
const BAZAR_PRICE_SCALE = 5;

const app = express();
app.set('trust proxy', 'loopback');   // derrière Apache (127.0.0.1)
app.use(express.json({ limit: '2mb' }));
// limites de débit : anti force brute (login par IP et par compte), anti fermes de
// comptes, et garde-fou sur les routes qui coûtent (rejeu, achats)
const limitLogin = rateLimit({ name: 'login', windowMs: 15 * 60000, max: 20 });
const limitLoginUser = rateLimit({ name: 'login-user', windowMs: 15 * 60000, max: 10,
  key: (req) => String((req.body || {}).username || '').trim().toLowerCase() });
const limitRegister = rateLimit({ name: 'register', windowMs: 60 * 60000, max: 5 });
const limitAccount = rateLimit({ name: 'account', windowMs: 15 * 60000, max: 30 });
const limitPassword = rateLimit({ name: 'password', windowMs: 15 * 60000, max: 5 });
const limitGame = rateLimit({ name: 'game', windowMs: 60000, max: 20 });
const limitBuy = rateLimit({ name: 'buy', windowMs: 60000, max: 60 });
// réponses API jamais mises en cache (sinon /me peut renvoyer des cartes « toujours dispo »)
app.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

// ===== Utilitaires =====
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function parseCookies(req) {
  const h = req.headers.cookie || '';
  const out = {};
  h.split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
// ===== Session commune aux jeux (Snake, Intrusion, Fever) =====
// Un seul cookie, posé sur le domaine parent, et une seule table `mt_sessions` :
// se connecter à un jeu ouvre la session sur les trois, se déconnecter la ferme
// partout. L'ancien cookie propre au jeu reste accepté le temps que les sessions
// déjà ouvertes s'éteignent.
const SESSION_COOKIE = 'mt_token';
const LEGACY_COOKIE = 'mt_snake_token';
const COOKIE_DOMAIN = process.env.COOKIE_DOMAIN || '';   // ex. .exemple.com pour partager la session entre sous-domaines
const SESSION_DAYS = 30;

function sessionCookie(token) {
  return `${SESSION_COOKIE}=${token}; ${COOKIE_DOMAIN ? `Domain=${COOKIE_DOMAIN}; ` : ''}Path=/; HttpOnly; Secure;`
    + ` SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`;
}
// on efface aussi l'ancien cookie, sans quoi il ressusciterait la session
function clearSessionCookies() {
  return [`${SESSION_COOKIE}=; ${COOKIE_DOMAIN ? `Domain=${COOKIE_DOMAIN}; ` : ''}Path=/; Max-Age=0`,
    `${LEGACY_COOKIE}=; Path=/; Max-Age=0`];
}
function sessionToken(req) {
  const c = parseCookies(req);
  return c[SESSION_COOKIE] || c[LEGACY_COOKIE] || null;
}
// Mots de passe : les comptes importés de Motion Twin ($2y$) étaient comparés en
// MAJUSCULES. On accepte toujours ces hashes, mais tout nouveau hash conserve la casse
// (coût bcrypt 10) et un ancien hash est re-haché à la première connexion réussie.
// Même logique sur les trois serveurs (la table users est commune).
const BCRYPT_COST = 10;
const DUMMY_HASH = bcrypt.hashSync('kitsune-dummy-password', BCRYPT_COST);
async function checkPassword(uid, password, hashed) {
  const hash = (hashed || '').replace(/^\$2y\$/, '$2b$');
  if (!hash) return false;
  const pw = String(password).trim();
  if (await bcrypt.compare(pw, hash)) return true;
  if (pw !== pw.toUpperCase() && await bcrypt.compare(pw.toUpperCase(), hash)) {
    const nh = await bcrypt.hash(pw, BCRYPT_COST);
    await pool.query('UPDATE users SET hashed_secret=$2 WHERE uid=$1', [uid, nh]).catch(() => {});
    return true;
  }
  return false;
}
async function newSession(uid) {
  const token = crypto.randomBytes(32).toString('hex');
  await pool.query('INSERT INTO mt_sessions (token, uid) VALUES ($1,$2)', [token, uid]);
  await pool.query('DELETE FROM mt_sessions WHERE expires < now()');
  return token;
}
// table commune + reprise des sessions déjà ouvertes (personne n'est déconnecté)
async function initSessions() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS mt_sessions (
      token text PRIMARY KEY,
      uid int NOT NULL,
      expires timestamptz NOT NULL DEFAULT now() + interval '30 days'
    );
    INSERT INTO mt_sessions (token, uid, expires)
      SELECT token, uid, expires FROM mt_snake_sessions ON CONFLICT (token) DO NOTHING;
    -- coffre quotidien de Kitsune : une ligne par joueur et par jour, même garde-fou
    -- que les autres bonus. La colonne kind vaut 'tokens' ou 'card'.
    CREATE TABLE IF NOT EXISTS mt_snake_daily_box (
      day date NOT NULL,
      uid int NOT NULL,
      kind text NOT NULL,
      amount int,
      card int,
      claimed timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (day, uid)
    );
    -- bonus quotidien en cartes : cinq cartes communes ou normales, les mêmes pour
    -- tout le monde, dont le joueur en choisit une à l'aveugle. La colonne ord mémorise
    -- la disposition tirée au moment du choix, pour pouvoir toutes les révéler ensuite.
    -- (pas d'accent grave dans ce bloc : il est dans un gabarit JS délimité par des
    -- accents graves, un seul suffit à le refermer)
    CREATE TABLE IF NOT EXISTS mt_snake_daily_cards (
      day date NOT NULL,
      uid int NOT NULL,
      slot int NOT NULL,
      card int NOT NULL,
      ord int[] NOT NULL,
      claimed timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (day, uid)
    );
    -- bonus quotidien de jetons : une ligne par joueur et par jour. La clé primaire
    -- (day, uid) est ce qui interdit de réclamer deux fois, pas un test applicatif.
    CREATE TABLE IF NOT EXISTS mt_snake_daily_bonus (
      day date NOT NULL,
      uid int NOT NULL,
      amount int NOT NULL,
      claimed timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (day, uid)
    );
    -- scores élevés que le rejeu n'a pas confirmés : gardés pour examen
    -- langue choisie dans les Paramètres (fr/en), null = détection du navigateur
    ALTER TABLE users ADD COLUMN IF NOT EXISTS lang text;
    CREATE TABLE IF NOT EXISTS mt_snake_anomalies (
      id serial PRIMARY KEY,
      uid int NOT NULL,
      game int,
      seen timestamptz NOT NULL DEFAULT now(),
      reason text NOT NULL,
      stored int,
      replayed int
    );
    -- réglages ajustables depuis la page d'administration (une seule ligne jsonb)
    CREATE TABLE IF NOT EXISTS mt_snake_settings (
      id int PRIMARY KEY,
      data jsonb NOT NULL
    );
    -- droits d'administration par compte : { global, snake, intrusion, fever }
    -- (l'uid 0 reste administrateur permanent, sans passer par cette colonne)
    ALTER TABLE users ADD COLUMN IF NOT EXISTS rights jsonb NOT NULL DEFAULT '{}';
  `);
}

// ===== Réglages ajustables (page d'administration) =====
// Une seule ligne jsonb en base, recopiée en mémoire au démarrage : le code lit SET.*
// partout, et /admin/settings modifie les deux à la fois. Tout champ absent de la base
// retombe sur sa valeur d'origine.
const SET_DEFAULTS = {
  bonusMin: 20, bonusMax: 200,                  // bonus quotidien de jetons (page Bonus)
  boxTokensMin: 10, boxTokensMax: 60,           // coffre du jour : lot en jetons
  cardRarities: { C: true, U: true, R: true },  // raretés admises dans les 5 cartes du jour
  unknownCostPerCard: 10,                       // carte inconnue : jetons par carte possédée
  unknownMinKnown: 80,                          // carte inconnue : cartes minimum possédées
  bazarMinCards: 20,                            // bazar de Mephistouf : cartes minimum
  tokensPer10k: 5, tokensPer100k: 50,           // jetons de fin de partie
  // jetons crédités à l'accomplissement de chaque quête, indexés par identifiant
  // de quête (l'index de QUESTS, PAS le numéro d'affichage `order`)
  questTokens: QUESTS.map(q => q.tokens),
};
const SET = JSON.parse(JSON.stringify(SET_DEFAULTS));

/* Applique un objet partiel (venant de la base ou de /admin/settings) après
   validation : renvoie null si tout est bon, sinon le nom de l'erreur — et dans ce
   cas SET n'est pas modifié. */
function applySettings(d) {
  if (!d || typeof d !== 'object') return 'bad_params';
  const out = JSON.parse(JSON.stringify(SET));
  for (const k of ['bonusMin', 'bonusMax', 'boxTokensMin', 'boxTokensMax',
    'unknownCostPerCard', 'unknownMinKnown', 'bazarMinCards', 'tokensPer10k', 'tokensPer100k']) {
    if (d[k] === undefined) continue;
    const v = parseInt(d[k]);
    if (!Number.isInteger(v) || v < 0 || v > 1000000) return 'bad_' + k;
    out[k] = v;
  }
  if (d.cardRarities !== undefined) {
    const c = d.cardRarities;
    if (!c || typeof c !== 'object') return 'bad_cardRarities';
    // tout décoché est permis : le bonus des 5 cartes du jour est alors désactivé
    out.cardRarities = { C: !!c.C, U: !!c.U, R: !!c.R };
  }
  if (d.questTokens !== undefined) {
    const a = Array.isArray(d.questTokens) ? d.questTokens.map(x => parseInt(x)) : null;
    if (!a || a.length !== QUESTS.length
      || !a.every(v => Number.isInteger(v) && v >= 0 && v <= 1000000)) return 'bad_questTokens';
    out.questTokens = a;
  }
  if (out.bonusMin > out.bonusMax) return 'bad_bonus_range';
  if (out.boxTokensMin > out.boxTokensMax) return 'bad_box_range';
  Object.assign(SET, out);
  return null;
}
async function loadSettings() {
  const r = await pool.query('SELECT data FROM mt_snake_settings WHERE id=1');
  if (r.rowCount) applySettings(r.rows[0].data);
}
async function saveSettings() {
  await pool.query(
    `INSERT INTO mt_snake_settings (id, data) VALUES (1, $1)
     ON CONFLICT (id) DO UPDATE SET data = $1`, [JSON.stringify(SET)]);
}

async function auth(req, res, next) {
  try {
    const tok = sessionToken(req);
    if (!tok) return res.status(401).json({ error: 'not_logged' });
    const r = await pool.query(
      `SELECT s.uid, c.login, c.rights FROM mt_sessions s JOIN users c ON c.uid = s.uid
       WHERE s.token = $1 AND s.expires > now() AND NOT c.disabled`, [tok]);
    if (r.rowCount === 0) return res.status(401).json({ error: 'not_logged' });
    // session ouverte avant la fusion : on pose le cookie commun au passage
    if (!parseCookies(req)[SESSION_COOKIE]) res.append('Set-Cookie', sessionCookie(tok));
    req.uid = r.rows[0].uid;
    req.userName = r.rows[0].login;   // on affiche le nom d'utilisateur (login), pas le display name
    req.rights = r.rows[0].rights || {};
    next();
  } catch (e) { next(e); }
}
// Les jetons ne sont PAS propres à Snake : ils vivent dans users.tokens, partagés
// par tous les jeux (Snake, Intrusion, Fever). La jointure les ramène ici sous le
// même nom `tokens`, comme quand la colonne appartenait à mt_snake_players.
const PLAYER_SELECT =
  `SELECT p.*, u.tokens FROM mt_snake_players p JOIN users u ON u.uid = p.uid WHERE p.uid=$1`;

async function ensurePlayer(uid) {
  const r = await pool.query(PLAYER_SELECT, [uid]);
  if (r.rowCount > 0) return r.rows[0];
  await pool.query('INSERT INTO mt_snake_players (uid) VALUES ($1) ON CONFLICT DO NOTHING', [uid]);
  // cartes de départ
  for (const id of START_CARDS) {
    await pool.query('INSERT INTO mt_snake_cards (uid, card) VALUES ($1,$2)', [uid, CARD_BY_ID[id].idx]);
  }
  return (await pool.query(PLAYER_SELECT, [uid])).rows[0];
}
// Cartes saisonnières : ne tombent qu'à une période de l'année (getMonth 0-11).
// Couronne (CHRISTMAS) = Noël uniquement (décembre = mois 11). [wiki muxxu:snake]
const SEASONAL = { CHRISTMAS: 11 };
function inSeason(c) {
  const m = SEASONAL[c.id];
  return m == null || new Date().getMonth() === m;
}
function drawCard(rarityRand) {
  // tirage : C 60%, U 30%, R 10%
  const n = Math.random();
  const freq = n < 0.6 ? 'C' : (n < 0.9 ? 'U' : 'R');
  const pool_ = DROPPABLE.filter(c => c.freq === freq && inSeason(c));
  return pool_[Math.floor(Math.random() * pool_.length)];
}
function drawCardOfFreq(freq) {
  const pool_ = DROPPABLE.filter(c => c.freq === freq && inSeason(c));
  return pool_[Math.floor(Math.random() * pool_.length)];
}
// Couronne (CHRISTMAS) : au lancement, elle est remplacée par une carte à 1 ou 2 mojo,
// ce qui peut créer des combinaisons de cartes normalement impossibles. [wiki muxxu:snake]
const CROWN_POOL = RELEASED.filter(c => (c.mojo === 1 || c.mojo === 2) && c.id !== 'CHRISTMAS');
function swapCrowns(sel) {
  return sel.map(idx => CARDS[idx] && CARDS[idx].id === 'CHRISTMAS'
    ? CROWN_POOL[Math.floor(Math.random() * CROWN_POOL.length)].idx
    : idx);
}

// ===== Envoi de mail =====
// Expéditeur : MAIL_FROM. Pas de serveur mail pour l'instant : tant que
// MAIL_SMTP_HOST n'est pas défini, la fonction journalise sans rien envoyer. Dès qu'un
// serveur SMTP sera dispo (npm i nodemailer + variables MAIL_SMTP_*), l'envoi s'activera.
const MAIL_FROM = process.env.MAIL_FROM || 'noreply@localhost';
async function sendMail(to, subject, text) {
  const host = process.env.MAIL_SMTP_HOST;
  if (!host) {
    console.log(`[mail:stub] de ${MAIL_FROM} à ${to} — « ${subject} » (pas de SMTP configuré, non envoyé)`);
    return;
  }
  const nodemailer = require('nodemailer');
  const transport = nodemailer.createTransport({
    host,
    port: Number(process.env.MAIL_SMTP_PORT || 587),
    secure: process.env.MAIL_SMTP_SECURE === '1',
    auth: process.env.MAIL_SMTP_USER ? { user: process.env.MAIL_SMTP_USER, pass: process.env.MAIL_SMTP_PASS } : undefined,
  });
  await transport.sendMail({ from: MAIL_FROM, to, subject, text });
}

// ===== Auth =====
app.post('/login', limitLogin, limitLoginUser, async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password)
      return res.status(400).json({ error: 'missing' });
    // login insensible à la casse : les deux côtés sont comparés en minuscules
    const r = await pool.query('SELECT uid, hashed_secret, disabled FROM users WHERE lower(login)=lower($1)', [username.trim()]);
    // compte inconnu : comparaison factice pour ne pas révéler l'existence par le temps de réponse
    if (r.rowCount !== 1 || r.rows[0].disabled) {
      await bcrypt.compare(password, DUMMY_HASH);
      return res.status(401).json({ error: 'bad_credentials' });
    }
    const ok = await checkPassword(r.rows[0].uid, password, r.rows[0].hashed_secret);
    if (!ok) return res.status(401).json({ error: 'bad_credentials' });
    const uid = r.rows[0].uid;
    const token = await newSession(uid);
    await ensurePlayer(uid);
    res.setHeader('Set-Cookie', sessionCookie(token));
    res.json({ success: true });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});
// Inscription : crée un compte (User / mot de passe / mail) puis connecte directement.
app.post('/register', limitRegister, async (req, res) => {
  try {
    let { username, password, email } = req.body || {};
    username = String(username || '').trim();
    email = String(email || '').trim();
    password = String(password || '').trim();
    if (!username || !password || !email) return res.status(400).json({ error: 'missing' });
    if (!/^[a-zA-Z0-9._-]{3,20}$/.test(username)) return res.status(400).json({ error: 'bad_username' });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'bad_email' });
    if (password.length < 8 || password.length > 72) return res.status(400).json({ error: 'bad_password' });
    if (email.length > 254) return res.status(400).json({ error: 'bad_email' });
    const login = username;          // casse conservée ; l'unicité est vérifiée sans la casse
    const dup = await pool.query('SELECT 1 FROM users WHERE lower(login)=lower($1) OR lower(email)=lower($2)', [login, email]);
    if (dup.rowCount > 0) return res.status(409).json({ error: 'exists' });
    const hash = await bcrypt.hash(password, BCRYPT_COST);
    const ins = await pool.query(
      `INSERT INTO users (uid, login, email, hashed_secret, disabled)
       VALUES (nextval('users_uid_seq'), $1, $2, $3, false) RETURNING uid`,
      [login, email, hash]);
    const uid = ins.rows[0].uid;
    await ensurePlayer(uid);   // joueur + cartes de départ
    sendMail(email, 'Bienvenue sur Kitsune Snake',
      `Bonjour ${username},\n\nTon compte Kitsune est créé, bon jeu sur Snake !`).catch(e => console.error('mail', e));
    // connexion automatique
    const token = await newSession(uid);
    res.setHeader('Set-Cookie', sessionCookie(token));
    res.json({ success: true });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});
// ===== Compte (modale « Paramètres » de la barre Twinoid) =====
// Routes identiques sur les trois serveurs (le compte `users` est commun) : le modal
// appelle l'API du site courant. Suppression : toutes les tables de la base qui
// portent une colonne uid sont purgées (les trois jeux + sessions), puis `users`.
const ACCOUNT_DELETE_PHRASE = 'SUPPRIMER MON COMPTE';
// phrase de confirmation selon la langue du site ; le client affiche celle de sa langue,
// la suppression accepte l'une ou l'autre
const ACCOUNT_DELETE_PHRASES = { fr: ACCOUNT_DELETE_PHRASE, en: 'DELETE MY ACCOUNT' };
app.get('/account', auth, async (req, res) => {
  try {
    const r = await pool.query('SELECT login, email, avatar, created_at FROM users WHERE uid=$1', [req.uid]);
    if (!r.rowCount) return res.status(404).json({ error: 'unknown' });
    const u = r.rows[0];
    res.json({ uid: req.uid, login: u.login, email: u.email || '',
      avatar: u.avatar || null,
      created: u.created_at, admin: req.uid === 0, deletePhrase: ACCOUNT_DELETE_PHRASE, deletePhrases: ACCOUNT_DELETE_PHRASES });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});
app.post('/account/login', auth, limitAccount, async (req, res) => {
  try {
    const username = String((req.body || {}).username || '').trim();
    if (!/^[a-zA-Z0-9._-]{3,20}$/.test(username)) return res.status(400).json({ error: 'bad_username' });
    const login = username;          // casse conservée ; unicité vérifiée sans la casse
    const dup = await pool.query('SELECT 1 FROM users WHERE lower(login)=lower($1) AND uid<>$2', [login, req.uid]);
    if (dup.rowCount) return res.status(400).json({ error: 'exists' });
    await pool.query('UPDATE users SET login=$2 WHERE uid=$1', [req.uid, login]);
    res.json({ login });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});
app.post('/account/email', auth, limitAccount, async (req, res) => {
  try {
    const email = String((req.body || {}).email || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'bad_email' });
    const dup = await pool.query('SELECT 1 FROM users WHERE email=$1 AND uid<>$2', [email, req.uid]);
    if (dup.rowCount) return res.status(400).json({ error: 'exists' });
    await pool.query('UPDATE users SET email=$2 WHERE uid=$1', [req.uid, email]);
    res.json({ email });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});
app.post('/account/password', auth, limitPassword, async (req, res) => {
  try {
    const cur = String((req.body || {}).current || '');
    const pw = String((req.body || {}).password || '');
    if (pw.length < 8 || pw.length > 72) return res.status(400).json({ error: 'bad_password' });
    const r = await pool.query('SELECT hashed_secret FROM users WHERE uid=$1', [req.uid]);
    if (!r.rowCount) return res.status(404).json({ error: 'unknown' });
    const ok = await checkPassword(req.uid, cur, r.rows[0].hashed_secret);
    if (!ok) return res.status(400).json({ error: 'bad_current' });
    const nh = await bcrypt.hash(pw, BCRYPT_COST);
    await pool.query('UPDATE users SET hashed_secret=$2 WHERE uid=$1', [req.uid, nh]);
    // les autres sessions (autres appareils, cookie volé) sont fermées ; celle-ci reste ouverte
    await pool.query('DELETE FROM mt_sessions WHERE uid=$1 AND token<>$2', [req.uid, sessionToken(req)]);
    res.json({ changed: true });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});
// ===== Langue du compte (fr / en ; null = détection navigateur) =====
app.post('/account/lang', auth, async (req, res) => {
  try {
    let lang = (req.body || {}).lang;
    lang = lang === 'fr' || lang === 'en' ? lang : null;
    await pool.query('UPDATE users SET lang=$2 WHERE uid=$1', [req.uid, lang]);
    res.json({ lang });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});
app.post('/account/avatar', auth, limitAccount, async (req, res) => {
  try {
    let avatar = (req.body || {}).avatar;
    const dir = AVATAR_DIR;                                   // dossier servi publiquement sous AVATAR_URL
    const exts = ['png', 'gif', 'jpg', 'webp'];
    const wipe = () => { for (const e of exts) { try { fs.unlinkSync(`${dir}/${req.uid}.${e}`); } catch (_) { /* absent */ } } };
    if (avatar == null || avatar === '') {
      wipe();
      await pool.query('UPDATE users SET avatar=NULL WHERE uid=$1', [req.uid]);
      return res.json({ avatar: null });
    }
    // data URL -> octets ; le type est lu dans les octets eux-mêmes (signature), pas
    // dans l'en-tête. PNG (transparence conservée) et GIF (animations conservées) sont
    // stockés tels quels, JPEG/WebP aussi ; 512 Ko max.
    const m = /^data:image\/[a-z+]+;base64,([A-Za-z0-9+/=]+)$/.exec(String(avatar));
    if (!m) return res.status(400).json({ error: 'bad_avatar' });
    const buf = Buffer.from(m[1], 'base64');
    if (buf.length < 8 || buf.length > 512 * 1024) return res.status(400).json({ error: 'bad_avatar' });
    let ext = null;
    if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) ext = 'png';
    else if (buf.slice(0, 6).toString('latin1') === 'GIF89a' || buf.slice(0, 6).toString('latin1') === 'GIF87a') ext = 'gif';
    else if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) ext = 'jpg';
    else if (buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') ext = 'webp';
    if (!ext) return res.status(400).json({ error: 'bad_avatar' });
    fs.mkdirSync(dir, { recursive: true });
    wipe();
    fs.writeFileSync(`${dir}/${req.uid}.${ext}`, buf);
    // ?v= : l'URL change à chaque envoi, sinon le CDN/navigateur resservirait l'ancienne image
    const url = `${AVATAR_URL}/${req.uid}.${ext}?v=${Date.now().toString(36)}`;
    await pool.query('UPDATE users SET avatar=$2 WHERE uid=$1', [req.uid, url]);
    res.json({ avatar: url });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});
app.post('/account/delete', auth, limitAccount, async (req, res) => {
  try {
    if (req.uid === 0) return res.status(403).json({ error: 'admin' });
    const phrase = String((req.body || {}).phrase || '').trim().toUpperCase();
    if (!Object.values(ACCOUNT_DELETE_PHRASES).includes(phrase)) return res.status(400).json({ error: 'bad_phrase' });
    const tables = await pool.query(
      `SELECT table_name FROM information_schema.columns
       WHERE table_schema='public' AND column_name='uid' AND table_name<>'users' ORDER BY 1`);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const t of tables.rows) await client.query(`DELETE FROM "${t.table_name}" WHERE uid=$1`, [req.uid]);
      await client.query('DELETE FROM users WHERE uid=$1', [req.uid]);
      await client.query('COMMIT');
    } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
    console.log('[compte] suppression uid=' + req.uid + ' (' + tables.rowCount + ' tables)');
    res.json({ deleted: true });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

app.post('/logout', auth, async (req, res) => {
  try {
    const tok = sessionToken(req);
    await pool.query('DELETE FROM mt_sessions WHERE token=$1', [tok]);
    res.setHeader('Set-Cookie', clearSessionCookies());
    res.json({ success: true });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// ===== Profil / cartes =====
async function getCards(uid) {
  const t = today();   // date locale du serveur (heure française) — même source que le marquage
  // used_on::text -> "YYYY-MM-DD" pour comparer à today() sous forme de chaîne (sinon pg
  // renvoie un objet Date dont String() donne « Fri Jul 24 … », qui ne matche jamais)
  const r = await pool.query('SELECT id, card, used_on::text AS used_on FROM mt_snake_cards WHERE uid=$1 ORDER BY id', [uid]);
  return r.rows.map(row => ({
    cid: row.id,
    idx: row.card,
    available: !row.used_on || row.used_on.slice(0, 10) !== t,
  }));
}
app.get('/me', auth, async (req, res) => {
  try {
    const p = await ensurePlayer(req.uid);
    const cards = await getCards(req.uid);
    const av = await pool.query('SELECT avatar, lang FROM users WHERE uid=$1', [req.uid]);
    res.json({
      uid: req.uid, name: req.userName, login: req.userName, avatar: av.rowCount ? av.rows[0].avatar : null, lang: av.rowCount ? av.rows[0].lang : null,
      // admin = gestion de CE jeu ; siteAdmin = panneau Administration de la barre
      admin: gameAdmin(req), siteAdmin: siteAdmin(req),
      tokens: p.tokens, plays: p.plays, bestScore: p.best_score,
      cards,
    });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// ===== Partie =====
app.post('/game/start', auth, async (req, res) => {
  try {
    const p = await ensurePlayer(req.uid);
    const sel = (req.body || {}).cards; // array d'idx
    if (!Array.isArray(sel) || sel.length === 0) return res.json({ id: -1 });
    if (sel.length > MAX_HAND) return res.json({ id: -3 });
    const owned = await getCards(req.uid);
    // vérifie possession + disponibilité + règle multi
    const pool_ = owned.filter(c => c.available);
    const usedCids = [];
    let mojo = 0;
    const counts = {};
    for (const idx of sel) {
      const card = CARDS[idx];
      if (!card) return res.json({ id: -3 });
      counts[idx] = (counts[idx] || 0) + 1;
      if (counts[idx] > 1 && !card.multi) return res.json({ id: -3 });
      const found = pool_.find(c => c.idx === idx && !usedCids.includes(c.cid));
      if (!found) return res.json({ id: -3 });
      usedCids.push(found.cid);
      mojo += card.mojo;
    }
    // TRAINING seul autorisé hors mojo=6 (main de 1)
    const isTraining = sel.length === 1 && CARDS[sel[0]].id === 'TRAINING';
    if (!isTraining && mojo !== MAX_MOJO) return res.json({ id: -2 });
    // main max selon cartes (PICK_AXE/BOUNTY => 3, TRAINING => 1)
    let maxHand = MAX_HAND;
    for (const idx of sel) {
      const id = CARDS[idx].id;
      if (id === 'PICK_AXE' || id === 'BOUNTY') maxHand = Math.min(maxHand, 3);
    }
    if (sel.length > maxHand) return res.json({ id: -3 });
    // Couronne : remplacée au lancement par une carte à 1-2 mojo (la main jouée = finalSel,
    // renvoyée au client ; la validation mojo/multi ci-dessus s'est faite sur la sélection).
    const finalSel = swapCrowns(sel);
    const seed = crypto.randomInt(0, 1000000);
    const g = await pool.query(
      'INSERT INTO mt_snake_games (uid, cards, seed) VALUES ($1,$2,$3) RETURNING id',
      [req.uid, finalSel, seed]);
    // marque les cartes SÉLECTIONNÉES comme utilisées (la Couronne compte comme utilisée).
    // Recycleur : « les cartes sélectionnées avec recyclage pourront être rejouées
    // aujourd'hui » — la main reste donc disponible, mais le Recycleur lui-même est
    // consommé (sinon une rare à 0 mojo rendrait la collection entière inépuisable).
    if (!isTraining) {
      const recycled = sel.some(idx => CARDS[idx].id === 'RECYCLE');
      const consumed = recycled
        ? usedCids.filter((cid, i) => CARDS[sel[i]].id === 'RECYCLE')
        : usedCids;
      // date FRANÇAISE (today() = heure locale du serveur), pas CURRENT_DATE (UTC) : sinon
      // le soir (22h-minuit CEST) le jour UTC est en retard et getCards ne matche jamais
      await pool.query('UPDATE mt_snake_cards SET used_on = $2 WHERE id = ANY($1)', [consumed, today()]);
    }
    await pool.query('UPDATE mt_snake_players SET plays = plays + 1 WHERE uid=$1', [req.uid]);
    res.json({ id: g.rows[0].id, gid: seed, cards: finalSel });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// ===== Vérification des parties par rejeu =====
// La partie est déterministe : même graine, mêmes cartes et mêmes touches donnent
// exactement le même déroulement (voir replay_determinism.mjs). Toute partie hors
// Essai est rejouée dans un processus séparé (~1 s pour 3 min de jeu) : le score, les
// fruits mangés et la frutibarre maximale viennent du REJEU, jamais du client. Sans
// enregistrement, ou si le rejeu échoue ou diverge, la partie est marquée invalide
// et ne rapporte rien (anomalie journalisée dans mt_snake_anomalies).
const VERIFY_TIMEOUT = 60000;
const REPLAY_CONCURRENCY = 2;          // rejeux simultanés ; les autres attendent leur tour
const MAX_SCORE = 10000000;
const MAX_RECORD = 1 << 20;            // 1 Mo d'enregistrement (une partie de 3 min ≈ 10 Ko)
let replayRunning = 0;
const replayWaiting = [];

function replayScore(gameId) {
  return new Promise((resolve) => {
    const run = () => {
      replayRunning++;
      execFile(process.execPath, [path.join(__dirname, 'verify_replay.mjs'), String(gameId)],
        { timeout: VERIFY_TIMEOUT, maxBuffer: 1 << 20 }, (err, stdout) => {
          replayRunning--;
          if (replayWaiting.length) replayWaiting.shift()();
          if (err) return resolve({ error: String(err.message || err) });
          try { resolve(JSON.parse(stdout)); } catch (e) { resolve({ error: 'sortie illisible' }); }
        });
    };
    if (replayRunning < REPLAY_CONCURRENCY) run(); else replayWaiting.push(run);
  });
}

async function refuseGame(uid, gameId, reason, stored, replayed) {
  console.warn('[snake] partie non confirmée uid=' + uid + ' partie=' + gameId + ' : ' + reason);
  await pool.query('UPDATE mt_snake_games SET valid=false WHERE id=$1', [gameId]).catch(() => {});
  await pool.query(
    'INSERT INTO mt_snake_anomalies (uid, game, reason, stored, replayed) VALUES ($1,$2,$3,$4,$5)',
    [uid, gameId, reason, stored, replayed]).catch(() => {});
}

app.post('/game/end', auth, limitGame, async (req, res) => {
  try {
    const b = req.body || {};
    const id = parseInt(b.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'bad_id' });
    const scClient = Math.max(0, Math.min(MAX_SCORE, parseInt(b.score) || 0));
    const recB64 = typeof b.record === 'string' ? b.record : '';
    if (recB64.length > MAX_RECORD * 4 / 3 + 4) return res.status(400).json({ error: 'record_too_big' });
    const rec = recB64 ? Buffer.from(recB64, 'base64') : null;
    const pt = Math.max(0, Math.min(86400000, parseFloat(b.pt) || 0));
    const g = await pool.query('SELECT * FROM mt_snake_games WHERE id=$1 AND uid=$2', [id, req.uid]);
    if (g.rowCount === 0) return res.json({ err: 1, progression: [] });
    const game = g.rows[0];
    // partie d'essai (carte Essai seule) : ne compte pas pour le classement/récompenses
    const isTraining = Array.isArray(game.cards) && game.cards.length === 1
      && CARDS[game.cards[0]] && CARDS[game.cards[0]].id === 'TRAINING';
    // clôture atomique : une seule requête peut fermer la partie (pas de double crédit)
    const closed = await pool.query(
      `UPDATE mt_snake_games SET finished=now(), score=$1, record=$2, playtime=$3, valid=$5
       WHERE id=$4 AND uid=$6 AND finished IS NULL RETURNING id`,
      [scClient, rec, pt / 1000, id, !isTraining, req.uid]);
    if (closed.rowCount === 0) return res.json({ err: 0, progression: [] }); // déjà envoyée (retry)

    // ---- vérification par rejeu : score, fruits et frutibarre sortent du rejeu
    let sc = 0, fruitsEaten = [], fruti = 0;
    if (!isTraining) {
      let reason = null, replayed = null;
      if (!rec || !rec.length) reason = 'aucun enregistrement';
      else {
        const v = await replayScore(id);
        if (v.error != null || typeof v.replayed !== 'number') reason = 'rejeu impossible : ' + (v.error || '?');
        else if (v.replayed !== scClient) { replayed = v.replayed; reason = 'le rejeu donne ' + v.replayed + ' au lieu de ' + scClient; }
        else {
          sc = v.replayed;
          fruitsEaten = Array.isArray(v.fruits) ? v.fruits : [];
          fruti = Math.max(0, Math.min(1, typeof v.frutiMax === 'number' ? v.frutiMax : 0));
        }
      }
      if (reason != null) {
        // partie à 0 sans enregistrement (mort immédiate, fermeture de l'onglet) : rien à
        // réclamer, on ne l'invalide qu'en silence
        if (scClient === 0 && (!rec || !rec.length))
          await pool.query('UPDATE mt_snake_games SET valid=false WHERE id=$1', [id]).catch(() => {});
        else await refuseGame(req.uid, id, reason, scClient, replayed);
        return res.json({ err: 0, progression: [], tokensEarned: 0, newQuests: [], refused: true });
      }
    }

    // ---- progression encyclopéfruit
    // La partie d'Essai est un bac à sable : le jeu d'origine y bloque le tirage
    // sur un seul fruit (Game.getRandomFruitRank renvoie 5 en dur) et n'y fait
    // apparaître aucun bonus. Elle ne nourrit donc pas l'encyclopédie.
    const counts = {};
    fruitsEaten.forEach(gid => {
      gid = parseInt(gid);
      if (gid >= 0 && gid < FRUITS.length) counts[gid] = (counts[gid] || 0) + 1;
    });
    const progression = [];
    for (const gidStr of Object.keys(counts)) {
      const gid = parseInt(gidStr);
      const r = await pool.query(
        `INSERT INTO mt_snake_fruits (uid, gid, eaten) VALUES ($1,$2,$3)
         ON CONFLICT (uid,gid) DO UPDATE SET eaten = mt_snake_fruits.eaten + $3
         RETURNING eaten`, [req.uid, gid, counts[gid]]);
      const eaten = r.rows[0].eaten;
      const before = eaten - counts[gid];
      const lvl = EXPLIMIT.filter(l => eaten >= l).length;
      const lvlBefore = EXPLIMIT.filter(l => before >= l).length;
      if (lvl > lvlBefore) progression.push({ id: gid, lvl });
    }
    // ---- stats joueur
    const pokaransEaten = counts[POKARAN_GID] || 0;
    // partie d'essai : ni jetons ni record (best_score inchangé via GREATEST(best_score, 0))
    // jetons par tranche de 10 000 points + bonus à chaque tranche de 100 000 (réglables)
    const earned = isTraining ? 0
      : Math.floor(sc / 10000) * SET.tokensPer10k + Math.floor(sc / 100000) * SET.tokensPer100k;
    const p = await pool.query(
      `UPDATE mt_snake_players SET pokarans = pokarans + $2,
        best_score = GREATEST(best_score, $3) WHERE uid=$1 RETURNING pokarans`,
      [req.uid, pokaransEaten, isTraining ? 0 : sc]);
    if (earned) await pool.query('UPDATE users SET tokens = tokens + $2 WHERE uid=$1', [req.uid, earned]);
    // ---- quêtes
    // Même règle que pour l'encyclopédie : l'Essai est un bac à sable, il ne
    // débloque pas de carte de quête.
    const newQuests = [];
    if (!isTraining) {
      const discR = await pool.query('SELECT COUNT(*) FROM mt_snake_fruits WHERE uid=$1 AND eaten>=3', [req.uid]);
      const discovered = parseInt(discR.rows[0].count);
      const pokarans = p.rows[0].pokarans;
      const tests = [
        sc > 20000, discovered >= 100, sc > 100000, sc === 30000,
        sc > 300000, discovered >= 300, pokarans >= 1000,
        fruti >= 0.8,
      ];
      for (let q = 0; q < QUESTS.length; q++) {
        if (!tests[q]) continue;
        // l'insertion fait foi : une quête déjà accomplie (ou accomplie en parallèle) ne
        // rapporte rien une seconde fois
        const ins = await pool.query(
          'INSERT INTO mt_snake_quests (uid,quest) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING quest', [req.uid, q]);
        if (ins.rowCount === 0) continue;
        await pool.query('INSERT INTO mt_snake_cards (uid,card) VALUES ($1,$2)', [req.uid, CARD_BY_ID[QUESTS[q].card].idx]);
        await pool.query('UPDATE users SET tokens = tokens + $2 WHERE uid=$1', [req.uid, SET.questTokens[q] || 0]);
        newQuests.push(q);
      }
    }
    res.json({ err: 0, progression, tokensEarned: earned, newQuests });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// ===== Encyclopéfruit =====
app.get('/encyclo', auth, async (req, res) => {
  try {
    await ensurePlayer(req.uid);
    const r = await pool.query('SELECT gid, eaten FROM mt_snake_fruits WHERE uid=$1', [req.uid]);
    const out = {};
    r.rows.forEach(row => {
      out[row.gid] = { eaten: row.eaten, lvl: EXPLIMIT.filter(l => row.eaten >= l).length };
    });
    res.json({ fruits: out });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// ===== Quêtes =====
app.get('/quests', auth, async (req, res) => {
  try {
    await ensurePlayer(req.uid);
    const doneR = await pool.query('SELECT quest, done_at FROM mt_snake_quests WHERE uid=$1', [req.uid]);
    const done = {};
    doneR.rows.forEach(r => done[r.quest] = r.done_at);
    // toutes les quêtes sont visibles dès le départ, comme dans le jeu d'origine
    const list = QUESTS
      .map((q, i) => ({
        id: i,
        order: q.order,
        card: CARD_BY_ID[q.card].idx,
        cardName: CARD_BY_ID[q.card].name,
        tokens: SET.questTokens[i] != null ? SET.questTokens[i] : q.tokens,
        desc: q.desc,
        success: done[i] != null,
      }))
      .sort((a, b) => a.order - b.order);
    res.json({ list });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// ===== Scores =====
app.get('/scores', auth, async (req, res) => {
  try {
    const section = req.query.section || 'top';
    const period = parseInt(req.query.period) || 0; // 0 semaine 1 mois 2 année
    const days = [7, 30, 365][period] || 7;
    let rows;
    if (section === 'archive') {
      rows = (await pool.query(
        `SELECT g.id, g.score, g.cards, g.seed, g.finished, c.login, c.avatar
         FROM mt_snake_games g JOIN users c ON c.uid=g.uid
         WHERE g.uid=$1 AND g.finished IS NOT NULL AND g.valid ORDER BY g.finished DESC LIMIT 50`, [req.uid])).rows;
    } else {
      rows = (await pool.query(
        `SELECT DISTINCT ON (g.uid) g.id, g.score, g.cards, g.seed, g.finished, c.login, c.avatar
         FROM mt_snake_games g JOIN users c ON c.uid=g.uid
         WHERE g.uid <> 0                    -- le compte d'administration n'est jamais classé
           AND g.finished IS NOT NULL AND g.valid AND g.finished > now() - ($1 || ' days')::interval
         ORDER BY g.uid, g.score DESC`, [days])).rows;
      rows.sort((a, b) => b.score - a.score);
      rows = rows.slice(0, 50);
    }
    res.json({
      list: rows.map(r => ({
        id: r.id, score: r.score, cards: r.cards,
        name: r.login, date: r.finished, avatar: r.avatar || null,
      })),
    });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// ===== Replay =====
app.get('/replay/:id', auth, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT g.id, g.cards, g.seed, g.score, g.record, g.finished, c.login
       FROM mt_snake_games g JOIN users c ON c.uid=g.uid WHERE g.id=$1 AND g.record IS NOT NULL`,
      [req.params.id]);
    if (r.rowCount === 0) return res.status(404).json({ error: 'not_found' });
    const g = r.rows[0];
    res.json({
      id: g.id, cards: g.cards, seed: g.seed, score: g.score,
      record: g.record.toString('base64'),
      name: g.login, date: g.finished,
    });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// ===== Collection / boutique / tombola =====
async function getLotteryInfo() {
  const t = today();
  let d = await pool.query('SELECT * FROM mt_snake_lottery_draws WHERE day=$1', [t]);
  if (d.rowCount === 0) {
    const droppable = DROPPABLE.filter(inSeason);   // pas de carte saisonnière hors saison, ni Essai
    const card = droppable[Math.floor(Math.random() * droppable.length)];
    await pool.query('INSERT INTO mt_snake_lottery_draws (day, card) VALUES ($1,$2) ON CONFLICT DO NOTHING', [t, card.idx]);
    d = await pool.query('SELECT * FROM mt_snake_lottery_draws WHERE day=$1', [t]);
  }
  // gagnant d'hier : tirage paresseux
  const yd = await pool.query(
    `SELECT * FROM mt_snake_lottery_draws WHERE day < $1 AND winner_uid IS NULL AND winner_name IS NULL ORDER BY day DESC`, [t]);
  for (const draw of yd.rows) {
    const tickets = await pool.query('SELECT uid, tickets FROM mt_snake_lottery WHERE day=$1', [draw.day]);
    let total = 0;
    tickets.rows.forEach(r => total += r.tickets);
    if (total === 0) {
      await pool.query("UPDATE mt_snake_lottery_draws SET winner_name='' WHERE day=$1", [draw.day]);
      continue;
    }
    let pick = Math.floor(Math.random() * total);
    let winner = null;
    for (const r of tickets.rows) { pick -= r.tickets; if (pick < 0) { winner = r.uid; break; } }
    const nm = await pool.query('SELECT login FROM users WHERE uid=$1', [winner]);
    await pool.query('UPDATE mt_snake_lottery_draws SET winner_uid=$1, winner_name=$2, total_tickets=$3 WHERE day=$4',
      [winner, nm.rows[0].login, total, draw.day]);
    await pool.query('INSERT INTO mt_snake_cards (uid, card) VALUES ($1,$2)', [winner, draw.card]);
  }
  return (await pool.query('SELECT * FROM mt_snake_lottery_draws WHERE day=$1', [t])).rows[0];
}
app.get('/collection', auth, async (req, res) => {
  try {
    const p = await ensurePlayer(req.uid);
    const cards = await getCards(req.uid);
    const draw = await getLotteryInfo();
    const t = today();
    const myTickets = await pool.query('SELECT tickets FROM mt_snake_lottery WHERE day=$1 AND uid=$2', [t, req.uid]);
    const allTickets = await pool.query('SELECT COALESCE(SUM(tickets),0) s FROM mt_snake_lottery WHERE day=$1', [t]);
    const lastWin = await pool.query(
      `SELECT winner_name FROM mt_snake_lottery_draws WHERE day < $1 AND winner_name IS NOT NULL AND winner_name != '' ORDER BY day DESC LIMIT 1`, [t]);
    res.json({
      tokens: p.tokens,
      priceCard: CARD_COST, pricePack: BOOSTER_COST, priceTicket: TICKET_COST,
      cards,
      lotteryCard: draw.card,
      tickets: myTickets.rowCount ? myTickets.rows[0].tickets : 0,
      totalTickets: parseInt(allTickets.rows[0].s),
      lotteryWinner: lastWin.rowCount ? lastWin.rows[0].winner_name : null,
    });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});
// ===== Bonus quotidien : cartes =====
// Cinq cartes tirées pour la journée, LES MÊMES POUR TOUT LE MONDE : le tirage est
// déterministe à partir de la date, donc rien à stocker ni à synchroniser. Chacune des
// cinq tire d'abord sa rareté, puis une carte de cette rareté.
const BONUS_CARD_COUNT = 5;
const BONUS_CARD_FREQ = [                 // poids sur 100
  { freq: 'C', weight: 75 },              // commune
  { freq: 'U', weight: 20 },              // normale
  { freq: 'R', weight: 5 },               // rare
];

function seededRand(seed) {
  let h = 2166136261;
  for (const ch of String(seed)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  h >>>= 0;
  return () => {                       // xorshift32, comme le Rand du jeu
    h ^= h << 13; h >>>= 0;
    h ^= h >>> 17;
    h ^= h << 5; h >>>= 0;
    return h / 4294967296;
  };
}
function shuffled(a, rnd = Math.random) {
  const out = a.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
function dailyCardPool(day) {
  const rnd = seededRand(`cards:${day}`);
  // seules les raretés cochées dans les réglages d'administration peuvent tomber ;
  // les poids relatifs des raretés restantes ne changent pas. Aucune rareté cochée :
  // le bonus est désactivé (vivier vide, la page Bonus l'annonce).
  const freqs = BONUS_CARD_FREQ.filter(t => SET.cardRarities[t.freq]);
  if (freqs.length === 0) return [];
  // une file mélangée par rareté : prendre la première non servie revient à tirer au
  // hasard dans la rareté, sans boucle de rejet et sans doublon
  const queues = {};
  for (const t of freqs) {
    queues[t.freq] = shuffled(DROPPABLE.filter(c => c.freq === t.freq && inSeason(c)), rnd);
  }
  const total = freqs.reduce((n, t) => n + t.weight, 0);
  const out = [];
  const used = new Set();
  const free = (q) => q.find(c => !used.has(c.idx));
  while (out.length < BONUS_CARD_COUNT) {
    let r = rnd() * total;
    let pick = null;
    for (const t of freqs) {
      if (r < t.weight) { pick = free(queues[t.freq]); break; }
      r -= t.weight;
    }
    // rareté épuisée (ne peut arriver qu'avec un vivier minuscule) : on reprend ailleurs
    if (!pick) pick = freqs.map(t => free(queues[t.freq])).find(Boolean);
    if (!pick) break;
    used.add(pick.idx);
    out.push(pick.idx);
  }
  return out;
}
async function dailyCardState(uid) {
  const r = await pool.query(
    'SELECT slot, card, ord FROM mt_snake_daily_cards WHERE day=$1 AND uid=$2',
    [today(), uid]);
  const cardPool = dailyCardPool(today());
  return {
    pool: cardPool,
    disabled: cardPool.length === 0,   // aucune rareté cochée en administration
    claimed: r.rowCount > 0,
    slot: r.rowCount ? r.rows[0].slot : null,
    card: r.rowCount ? r.rows[0].card : null,
    order: r.rowCount ? r.rows[0].ord : null,
  };
}

app.post('/bonus/cards/pick', auth, async (req, res) => {
  try {
    await ensurePlayer(req.uid);
    const slot = parseInt(req.body.slot);
    if (!Number.isInteger(slot) || slot < 0 || slot >= BONUS_CARD_COUNT) {
      return res.status(400).json({ error: 'bad_slot' });
    }
    // L'ordre est tiré ICI, au moment du choix : les cinq cartes sont face cachée, le
    // joueur désigne une position, pas une carte. Rien à deviner côté client.
    const order = shuffled(dailyCardPool(today()));
    if (order.length === 0) return res.status(400).json({ error: 'disabled' });
    const card = order[slot];
    const ins = await pool.query(
      `INSERT INTO mt_snake_daily_cards (day, uid, slot, card, ord) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (day, uid) DO NOTHING RETURNING card`,
      [today(), req.uid, slot, card, order]);
    if (ins.rowCount === 0) {
      return res.status(400).json({ error: 'already', cards: await dailyCardState(req.uid) });
    }
    await pool.query('INSERT INTO mt_snake_cards (uid,card) VALUES ($1,$2)', [req.uid, card]);
    res.json({ order, slot, card });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// ===== Bonus de Kitsune : coffre quotidien =====
// Un coffre par jour, à la façon d'une caisse à butin : soit des jetons, soit une carte
// commune ou normale. Le lot est tiré par le SERVEUR ; le défilement côté client n'est
// qu'une mise en scène qui s'arrête dessus.
// Poids sur 100 : 60 % de jetons (montant uniforme entre SET.boxTokensMin et Max inclus,
// réglable en administration), 40 % de cartes, dont trois quarts de communes et un
// quart de normales — jamais de rare.
const BOX_REWARDS = [
  { kind: 'tokens', weight: 60 },
  { kind: 'card', freq: 'C', weight: 30 },
  { kind: 'card', freq: 'U', weight: 10 },
];
const drawBoxTokens = () =>
  SET.boxTokensMin + Math.floor(Math.random() * (SET.boxTokensMax - SET.boxTokensMin + 1));
// Carte inconnue : n'est proposée qu'à partir de MIN_KNOWN cartes différentes possédées,
// et coûte SET.unknownCostPerCard jetons par carte déjà découverte (doublons exclus).
// Le vivier est celui des 133 cartes sorties, TOUTES RARETÉS comprises — et sans filtre
// de saison : c'est un achat délibéré d'une carte manquante, pas un tirage, donc la
// Couronne de Noël doit rester atteignable toute l'année. La carte Essai en fait partie
// mais est donnée à l'inscription, elle ne peut donc jamais tomber dans les manquantes.
// cartes minimum avant d'être proposée : réglable (SET.unknownMinKnown)
const UNKNOWN_POOL = RELEASED;

function drawBoxReward() {
  const total = BOX_REWARDS.reduce((n, r) => n + r.weight, 0);
  let r = Math.random() * total;
  for (const t of BOX_REWARDS) {
    if (r < t.weight) {
      if (t.kind === 'tokens') return { kind: 'tokens', amount: drawBoxTokens(), card: null };
      const c = drawCardOfFreq(t.freq);
      return { kind: 'card', amount: null, card: c.idx };
    }
    r -= t.weight;
  }
  return { kind: 'tokens', amount: drawBoxTokens(), card: null };
}

// Décompte restreint au vivier achetable. Sans ce filtre, une carte possédée hors des
// 133 sorties gonflait `known`, `left` tombait à zéro trop tôt, et la collection était
// annoncée complète alors qu'il manquait encore des cartes bien réelles.
const UNKNOWN_IDX = UNKNOWN_POOL.map(c => c.idx);
async function knownCards(uid) {
  const r = await pool.query(
    'SELECT COUNT(DISTINCT card)::int AS n FROM mt_snake_cards WHERE uid=$1 AND card = ANY($2)',
    [uid, UNKNOWN_IDX]);
  return r.rows[0].n;
}
async function kitsuneState(uid) {
  const box = await pool.query(
    'SELECT kind, amount, card FROM mt_snake_daily_box WHERE day=$1 AND uid=$2',
    [today(), uid]);
  const known = await knownCards(uid);
  const left = UNKNOWN_POOL.length - known;
  // Liste des cartes encore à découvrir : le défilement de l'achat n'a le droit
  // d'afficher que celles-là, or le client ignore la collection du joueur.
  const owned = await pool.query(
    'SELECT DISTINCT card FROM mt_snake_cards WHERE uid=$1', [uid]);
  const have = new Set(owned.rows.map(r => r.card));
  const missing = UNKNOWN_POOL.filter(c => !have.has(c.idx)).map(c => c.idx);
  return {
    box: {
      claimed: box.rowCount > 0,
      reward: box.rowCount ? box.rows[0] : null,
      // vitrine du défilement : montants représentatifs répartis entre les bornes
      // réglées, sans révéler le lot
      pool: [...new Set(Array.from({ length: 6 },
        (_, i) => Math.round(SET.boxTokensMin + (SET.boxTokensMax - SET.boxTokensMin) * i / 5)))],
      // bornes du lot en jetons : le client en déduit le seuil des répliques de
      // Kitsune (sarcastique / sympathique), qui suit donc les réglages
      range: [SET.boxTokensMin, SET.boxTokensMax],
    },
    unknown: {
      known,
      total: UNKNOWN_POOL.length,
      min: SET.unknownMinKnown,
      cost: known * SET.unknownCostPerCard,
      left: Math.max(0, left),
      missing,
      available: known >= SET.unknownMinKnown && left > 0,
    },
  };
}

app.post('/bonus/box', auth, async (req, res) => {
  try {
    await ensurePlayer(req.uid);
    const rw = drawBoxReward();
    const ins = await pool.query(
      `INSERT INTO mt_snake_daily_box (day, uid, kind, amount, card) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (day, uid) DO NOTHING RETURNING kind`,
      [today(), req.uid, rw.kind, rw.amount, rw.card]);
    if (ins.rowCount === 0) {
      return res.status(400).json({ error: 'already', kitsune: await kitsuneState(req.uid) });
    }
    let tokens = null;
    if (rw.kind === 'tokens') {
      const u = await pool.query(
        'UPDATE users SET tokens = tokens + $2 WHERE uid=$1 RETURNING tokens',
        [req.uid, rw.amount]);
      tokens = u.rows[0].tokens;
    } else {
      await pool.query('INSERT INTO mt_snake_cards (uid,card) VALUES ($1,$2)', [req.uid, rw.card]);
      tokens = (await ensurePlayer(req.uid)).tokens;
    }
    res.json({ reward: rw, tokens, nextIn: Math.round(msUntilTomorrow() / 1000) });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

app.post('/bonus/unknown', auth, async (req, res) => {
  try {
    const p = await ensurePlayer(req.uid);
    const known = await knownCards(req.uid);
    if (known < SET.unknownMinKnown) return res.status(400).json({ error: 'too_few', known });
    const cost = known * SET.unknownCostPerCard;
    if (p.tokens < cost) return res.status(400).json({ error: 'no_tokens', cost });
    const state = await kitsuneState(req.uid);
    if (state.unknown.missing.length === 0) return res.status(400).json({ error: 'complete' });
    const idx = state.unknown.missing[
      Math.floor(Math.random() * state.unknown.missing.length)];
    const c = CARDS[idx];
    const u = await pool.query(
      'UPDATE users SET tokens = tokens - $2 WHERE uid=$1 AND tokens >= $2 RETURNING tokens',
      [req.uid, cost]);
    // la garde `tokens >= cost` dans l'UPDATE rejoue le test au niveau de la base :
    // deux onglets ne peuvent pas dépenser le même solde deux fois
    if (u.rowCount === 0) return res.status(400).json({ error: 'no_tokens', cost });
    await pool.query('INSERT INTO mt_snake_cards (uid,card) VALUES ($1,$2)', [req.uid, c.idx]);
    res.json({ card: c.idx, cost, tokens: u.rows[0].tokens,
      kitsune: await kitsuneState(req.uid) });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// ===== Bonus quotidien : jetons =====
function drawBonusAmount() {
  if (Math.random() < BONUS_MAX_P) return SET.bonusMax;
  return SET.bonusMin + Math.floor(Math.random() * (SET.bonusMax - SET.bonusMin));
}
// Minuit local du serveur (heure française) : même repère que today(), sinon le compte
// à rebours et la date de la ligne ne parleraient pas du même « jour ».
function msUntilTomorrow() {
  const d = new Date();
  const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0);
  return next - d;
}
// valeurs réglables affichées par la page Aide (publique, aucune donnée de compte)
app.get('/public-config', (req, res) => {
  res.json({
    bonusMin: SET.bonusMin, bonusMax: SET.bonusMax,
    tokensPer10k: SET.tokensPer10k, tokensPer100k: SET.tokensPer100k,
  });
});

app.get('/bonus', auth, async (req, res) => {
  try {
    const p = await ensurePlayer(req.uid);
    const r = await pool.query(
      'SELECT amount FROM mt_snake_daily_bonus WHERE day=$1 AND uid=$2', [today(), req.uid]);
    res.json({
      tokens: p.tokens,
      claimed: r.rowCount > 0,
      amount: r.rowCount ? r.rows[0].amount : null,
      nextIn: Math.round(msUntilTomorrow() / 1000),
      tiers: [SET.bonusMin, SET.bonusMax],
      cards: await dailyCardState(req.uid),
      kitsune: await kitsuneState(req.uid),
    });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});
app.post('/bonus/claim', auth, async (req, res) => {
  try {
    await ensurePlayer(req.uid);
    const amount = drawBonusAmount();
    // Course entre deux onglets : seule l'insertion qui passe crédite. ON CONFLICT DO
    // NOTHING ne renvoie aucune ligne à la seconde, qui repart donc les mains vides.
    const ins = await pool.query(
      `INSERT INTO mt_snake_daily_bonus (day, uid, amount) VALUES ($1,$2,$3)
       ON CONFLICT (day, uid) DO NOTHING RETURNING amount`,
      [today(), req.uid, amount]);
    if (ins.rowCount === 0) {
      const cur = await pool.query(
        'SELECT amount FROM mt_snake_daily_bonus WHERE day=$1 AND uid=$2', [today(), req.uid]);
      const p = await ensurePlayer(req.uid);
      return res.status(400).json({
        error: 'already', amount: cur.rowCount ? cur.rows[0].amount : null, tokens: p.tokens });
    }
    const upd = await pool.query(
      'UPDATE users SET tokens = tokens + $2 WHERE uid=$1 RETURNING tokens', [req.uid, amount]);
    res.json({
      amount,
      tokens: upd.rows[0].tokens,
      nextIn: Math.round(msUntilTomorrow() / 1000),
    });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

app.post('/shop/buy', auth, limitBuy, async (req, res) => {
  try {
    const p = await ensurePlayer(req.uid);
    const type = (req.body || {}).type;
    const cost = type === 'single' ? CARD_COST : type === 'pack' ? BOOSTER_COST : type === 'ticket' ? TICKET_COST : null;
    if (cost == null) return res.status(400).json({ error: 'bad_type' });
    // débit atomique : le solde est vérifié dans l'UPDATE (pas de solde négatif par
    // requêtes simultanées)
    const deb = await pool.query('UPDATE users SET tokens = tokens - $2 WHERE uid=$1 AND tokens >= $2 RETURNING tokens', [req.uid, cost]);
    if (deb.rowCount === 0) return res.status(400).json({ error: 'no_tokens' });
    const got = [];
    if (type === 'single') {
      const c = drawCard();
      await pool.query('INSERT INTO mt_snake_cards (uid,card) VALUES ($1,$2)', [req.uid, c.idx]);
      got.push(c.idx);
    } else if (type === 'pack') {
      const freqs = ['C', 'C', 'C', 'C', 'C', 'C', 'U', 'U', 'U', 'R'];
      for (const f of freqs) {
        const c = drawCardOfFreq(f);
        await pool.query('INSERT INTO mt_snake_cards (uid,card) VALUES ($1,$2)', [req.uid, c.idx]);
        got.push(c.idx);
      }
    } else {
      const t = today();
      await pool.query(
        `INSERT INTO mt_snake_lottery (day, uid, tickets) VALUES ($1,$2,1)
         ON CONFLICT (day,uid) DO UPDATE SET tickets = mt_snake_lottery.tickets + 1`, [t, req.uid]);
    }
    const np = await pool.query('SELECT tokens FROM users WHERE uid=$1', [req.uid]);
    res.json({ cards: got, tokens: np.rows[0].tokens });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// ===== Bazar de Mephistouf =====
function bazarNewDeal(ownedIdxCounts, prevPrices) {
  // choisit une carte que le joueur possède (hors cartes non-achetables comme Essai)
  const idxs = Object.keys(ownedIdxCounts)
    .filter(i => ownedIdxCounts[i] > 0 && !NON_DROPPABLE.has(CARDS[i] && CARDS[i].id));
  if (idxs.length === 0) return null;
  const idx = parseInt(idxs[Math.floor(Math.random() * idxs.length)]);
  const card = CARDS[idx];
  const { avg, spread, discount } = BAZAR_PRICES[card.freq] || BAZAR_PRICES.C;
  let price = avg + Math.floor(Math.random() * (spread + 1)) * (Math.floor(Math.random() * 2) * 2 - 1);
  let bonus = Math.random() < 0.5 ? Math.floor(Math.random() * (discount + 1)) : 0;
  price -= bonus;
  const raises = [];
  while (bonus > 0 && raises.length < 10) {
    if (Math.random() < 0.5) {
      const up = Math.floor(Math.random() * bonus) + 1;
      bonus -= up;
      raises.push(up);
    } else raises.push(0);
  }
  return {
    card: idx,
    price: price * BAZAR_PRICE_SCALE,
    raises: raises.map(r => r * BAZAR_PRICE_SCALE),
    raiseIndex: 0,
  };
}
app.get('/bazar', auth, async (req, res) => {
  try {
    await ensurePlayer(req.uid);
    const t = today();
    const cards = await getCards(req.uid);
    if (cards.length < SET.bazarMinCards) return res.json({ minCards: SET.bazarMinCards, count: cards.length, deal: null });
    let st = await pool.query('SELECT state FROM mt_snake_bazar WHERE uid=$1 AND day=$2', [req.uid, t]);
    let state;
    if (st.rowCount === 0) {
      const deals = BAZAR_STARTING_DEALS[Math.floor(Math.random() * BAZAR_STARTING_DEALS.length)];
      const mood = BAZAR_STARTING_MOODS[Math.floor(Math.random() * BAZAR_STARTING_MOODS.length)];
      state = { dealsLeft: deals, mood, current: null };
      await pool.query('INSERT INTO mt_snake_bazar (uid, day, state) VALUES ($1,$2,$3)', [req.uid, t, state]);
    } else state = st.rows[0].state;
    if (!state.current && state.dealsLeft > 0) {
      const counts = {};
      cards.forEach(c => counts[c.idx] = (counts[c.idx] || 0) + 1);
      state.current = bazarNewDeal(counts);
      if (state.current) state.dealsLeft--;
      await pool.query('UPDATE mt_snake_bazar SET state=$3 WHERE uid=$1 AND day=$2', [req.uid, t, state]);
    }
    res.json({
      minCards: SET.bazarMinCards, count: cards.length,
      deal: state.current ? { card: state.current.card, price: state.current.price } : null,
      dealsLeft: state.dealsLeft,
    });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});
app.post('/bazar/answer', auth, async (req, res) => {
  try {
    const t = today();
    const action = (req.body || {}).action; // 'no' | 'more' | 'ok'
    const st = await pool.query('SELECT state FROM mt_snake_bazar WHERE uid=$1 AND day=$2', [req.uid, t]);
    if (st.rowCount === 0 || !st.rows[0].state.current) return res.status(400).json({ error: 'no_deal' });
    const state = st.rows[0].state;
    const cur = state.current;
    let result = {};
    if (action === 'ok') {
      // vend la carte
      const r = await pool.query(
        'DELETE FROM mt_snake_cards WHERE id = (SELECT id FROM mt_snake_cards WHERE uid=$1 AND card=$2 LIMIT 1) RETURNING id',
        [req.uid, cur.card]);
      if (r.rowCount > 0) {
        await pool.query('UPDATE users SET tokens = tokens + $2 WHERE uid=$1', [req.uid, cur.price]);
        result.sold = cur.price;
      }
      state.current = null;
    } else if (action === 'more') {
      if (cur.raiseIndex < cur.raises.length && cur.raises[cur.raiseIndex] > 0) {
        cur.price += cur.raises[cur.raiseIndex];
        cur.raiseIndex++;
        result.raised = cur.price;
      } else if (cur.raiseIndex < cur.raises.length) {
        cur.raiseIndex++;
        result.stay = cur.price;
      } else {
        // Mephistouf abandonne cette carte
        state.current = null;
        result.next = true;
        if (--state.mood <= 0) { state.dealsLeft = 0; result.quit = true; }
      }
    } else { // no
      state.current = null;
      result.giveup = true;
      if (--state.mood <= 0) { state.dealsLeft = 0; result.quit = true; }
    }
    // deal suivant
    if (!state.current && state.dealsLeft > 0) {
      const cards = await getCards(req.uid);
      const counts = {};
      cards.forEach(c => counts[c.idx] = (counts[c.idx] || 0) + 1);
      state.current = bazarNewDeal(counts);
      if (state.current) state.dealsLeft--;
    }
    await pool.query('UPDATE mt_snake_bazar SET state=$3 WHERE uid=$1 AND day=$2', [req.uid, t, state]);
    const p = await pool.query('SELECT tokens FROM users WHERE uid=$1', [req.uid]);
    res.json({
      ...result,
      tokens: p.rows[0].tokens,
      deal: state.current ? { card: state.current.card, price: state.current.price } : null,
      finished: !state.current,
    });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// ===== Administration =====
// La vérification est refaite ici : masquer le lien côté client ne protège rien.
// L'uid 0 est l'administrateur permanent (admin partout, intouchable) ; les autres
// comptes portent leurs droits dans users.rights : { global, snake, intrusion,
// fever }. « global » donne l'administration de tous les jeux ET du site (panneau
// Administration de la barre) ; un droit de jeu n'ouvre que la gestion de ce jeu.
const ADMIN_UID = 0;
const GAME_KEY = 'snake';
const gameAdmin = (req) => req.uid === ADMIN_UID || !!(req.rights && (req.rights.global || req.rights[GAME_KEY]));
const siteAdmin = (req) => req.uid === ADMIN_UID || !!(req.rights && req.rights.global);
function adminOnly(req, res, next) {
  if (!gameAdmin(req)) return res.status(403).json({ error: 'forbidden' });
  next();
}
function siteAdminOnly(req, res, next) {
  if (!siteAdmin(req)) return res.status(403).json({ error: 'forbidden' });
  next();
}

// ---- comptes du site (modale « Administration » de la barre Twinoid) ----
// Routes identiques sur les trois serveurs (la table users est commune), réservées
// aux administrateurs globaux. L'uid 0 est intouchable d'ici : ni pseudo, ni
// e-mail, ni droits, ni suppression.
const RIGHT_KEYS = ['global', 'snake', 'intrusion', 'fever'];
app.get('/admin/site/users', auth, siteAdminOnly, async (req, res) => {
  try {
    const r = await pool.query(
      'SELECT uid, login, email, rights, disabled FROM users ORDER BY lower(login)');
    res.json({
      // permanentAdmin : le panneau ne propose le retrait du droit global qu'à lui
      permanentAdmin: req.uid === ADMIN_UID,
      users: r.rows.map(u => ({
        uid: u.uid, login: u.login, email: u.email || '',
        rights: u.rights || {}, disabled: u.disabled,
        protected: u.uid === ADMIN_UID,
      })),
    });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});
/* Cible d'une action : uid valide, existant, et jamais l'administrateur permanent.
   Répond soi-même en cas de refus et renvoie null. */
async function siteTarget(req, res) {
  const uid = parseInt((req.body || {}).uid);
  if (!Number.isInteger(uid)) { res.status(400).json({ error: 'bad_params' }); return null; }
  if (uid === ADMIN_UID) { res.status(403).json({ error: 'protected' }); return null; }
  const r = await pool.query('SELECT uid FROM users WHERE uid=$1', [uid]);
  if (!r.rowCount) { res.status(404).json({ error: 'unknown_player' }); return null; }
  return uid;
}
app.post('/admin/site/login', auth, siteAdminOnly, async (req, res) => {
  try {
    const uid = await siteTarget(req, res);
    if (uid == null) return;
    const username = String((req.body || {}).username || '').trim();
    if (!/^[a-zA-Z0-9._-]{3,20}$/.test(username)) return res.status(400).json({ error: 'bad_username' });
    const dup = await pool.query('SELECT 1 FROM users WHERE lower(login)=lower($1) AND uid<>$2', [username, uid]);
    if (dup.rowCount) return res.status(400).json({ error: 'exists' });
    await pool.query('UPDATE users SET login=$2 WHERE uid=$1', [uid, username]);
    res.json({ login: username });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});
app.post('/admin/site/email', auth, siteAdminOnly, async (req, res) => {
  try {
    const uid = await siteTarget(req, res);
    if (uid == null) return;
    const email = String((req.body || {}).email || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'bad_email' });
    const dup = await pool.query('SELECT 1 FROM users WHERE email=$1 AND uid<>$2', [email, uid]);
    if (dup.rowCount) return res.status(400).json({ error: 'exists' });
    await pool.query('UPDATE users SET email=$2 WHERE uid=$1', [uid, email]);
    res.json({ email });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});
app.post('/admin/site/rights', auth, siteAdminOnly, async (req, res) => {
  try {
    const uid = await siteTarget(req, res);
    if (uid == null) return;
    const b = (req.body || {}).rights;
    if (!b || typeof b !== 'object') return res.status(400).json({ error: 'bad_params' });
    const rights = {};
    for (const k of RIGHT_KEYS) if (b[k]) rights[k] = true;
    // le droit global ne se retire pas d'ici, sauf par l'administrateur permanent :
    // un admin global ne peut dégrader ni un autre admin global, ni lui-même
    if (!rights.global && req.uid !== ADMIN_UID) {
      const cur = await pool.query('SELECT rights FROM users WHERE uid=$1', [uid]);
      if (cur.rowCount && (cur.rows[0].rights || {}).global) {
        return res.status(403).json({ error: 'global_locked' });
      }
    }
    await pool.query('UPDATE users SET rights=$2 WHERE uid=$1', [uid, JSON.stringify(rights)]);
    res.json({ rights });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});
// même purge que la suppression de compte par son propriétaire : toutes les tables
// portant une colonne uid (les trois jeux + sessions), puis users
app.post('/admin/site/delete', auth, siteAdminOnly, async (req, res) => {
  try {
    const uid = await siteTarget(req, res);
    if (uid == null) return;
    const tables = await pool.query(
      `SELECT table_name FROM information_schema.columns
       WHERE table_schema='public' AND column_name='uid' AND table_name<>'users' ORDER BY 1`);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const t of tables.rows) await client.query(`DELETE FROM "${t.table_name}" WHERE uid=$1`, [uid]);
      await client.query('DELETE FROM users WHERE uid=$1', [uid]);
      await client.query('COMMIT');
    } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
    console.log('[admin] suppression du compte uid=' + uid + ' par uid=' + req.uid);
    res.json({ deleted: true });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

app.get('/admin/players', auth, adminOnly, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT p.uid, c.login AS name, c.tokens, p.plays, p.best_score, p.pokarans,
              (SELECT COUNT(*) FROM mt_snake_cards WHERE uid = p.uid) AS cards,
              (SELECT COUNT(*) FROM mt_snake_fruits WHERE uid = p.uid AND eaten >= 3) AS fruits,
              (SELECT COUNT(*) FROM mt_snake_quests WHERE uid = p.uid) AS quests
       FROM mt_snake_players p JOIN users c ON c.uid = p.uid
       ORDER BY p.best_score DESC`);
    res.json({ players: r.rows });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// `value` fixe le solde, `delta` l'ajuste — l'un ou l'autre
app.post('/admin/tokens', auth, adminOnly, async (req, res) => {
  try {
    const uid = parseInt(req.body.uid);
    if (!Number.isFinite(uid)) return res.status(400).json({ error: 'bad_params' });
    const hasValue = req.body.value !== undefined && req.body.value !== null;
    const n = parseInt(hasValue ? req.body.value : req.body.delta);
    if (!Number.isFinite(n)) return res.status(400).json({ error: 'bad_params' });
    const r = hasValue
      ? await pool.query(
        'UPDATE users SET tokens = GREATEST(0, $2) WHERE uid = $1 RETURNING tokens',
        [uid, n])
      : await pool.query(
        'UPDATE users SET tokens = GREATEST(0, tokens + $2) WHERE uid = $1 RETURNING tokens',
        [uid, n]);
    if (!r.rowCount) return res.status(404).json({ error: 'unknown_player' });
    res.json({ tokens: r.rows[0].tokens });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// réglages du jeu : bonus quotidien, coffre du jour, cartes du jour, carte inconnue,
// jetons de fin de partie — voir SET_DEFAULTS pour la liste des champs
app.get('/admin/settings', auth, adminOnly, (req, res) => {
  res.json({
    settings: SET, defaults: SET_DEFAULTS,
    // liste des quêtes pour le panneau : id = index de stockage, order = n° affiché
    quests: QUESTS.map((q, i) => ({ id: i, order: q.order, desc: q.desc })),
  });
});
app.post('/admin/settings', auth, adminOnly, async (req, res) => {
  try {
    const err = applySettings(req.body || {});
    if (err) return res.status(400).json({ error: err });
    await saveSettings();
    res.json({ settings: SET });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// remet Mephistouf au maximum pour la journée en cours
app.post('/admin/bazar', auth, adminOnly, async (req, res) => {
  try {
    const uid = parseInt(req.body.uid);
    if (!Number.isFinite(uid)) return res.status(400).json({ error: 'bad_params' });
    const state = { dealsLeft: 5, mood: 7, current: null };
    await pool.query(
      `INSERT INTO mt_snake_bazar (uid, day, state) VALUES ($1, $2, $3)
       ON CONFLICT (uid, day) DO UPDATE SET state = $3`, [uid, today(), state]);
    res.json({ ok: true, state });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// rend à nouveau disponibles toutes les cartes utilisées aujourd'hui
app.post('/admin/refresh-cards', auth, adminOnly, async (req, res) => {
  try {
    const uid = parseInt(req.body.uid);
    if (!Number.isFinite(uid)) return res.status(400).json({ error: 'bad_params' });
    const r = await pool.query(
      'UPDATE mt_snake_cards SET used_on = NULL WHERE uid = $1 AND used_on IS NOT NULL', [uid]);
    res.json({ ok: true, freed: r.rowCount });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// ===== Tournoi (browser/Draft.hx + Data.hx) =====
// Le tournoi d'origine est une partie temps réel à 6 joueurs sur socket. Ici il n'y a
// qu'un compte réel : les 5 adversaires sont des bots, exactement comme la simulation
// `#if dev` du source, qui les nomme bumdum / Irvie / Warp / Deepnight / Yota / Hiko.
// Tournoi suspendu (retiré du menu du site) : la page /tournoi reste servie et un draft
// déjà commencé peut se finir, mais toute nouvelle inscription est refusée. L'ouverture
// forcée d'admin (/admin/draft) passe outre, pour les tests.
const DRAFT_CLOSED = true;
const DRAFT_COST = 500;
const DRAFT_PLAYER_MAX = 6;
const DRAFT_TIME_OPEN = 18;
const DRAFT_TIME_CLOSE = 20;
const DRAFT_TIME_PICK = 8000;         // par carte restant dans le pack
const DRAFT_PRIZES = [200, 100, 50];
const DRAFT_PACK = 10;                // cartes par pack, donc par joueur au final
const BOT_NAMES = ['bumdum', 'Irvie', 'Warp', 'Deepnight', 'Yota', 'Hiko'];

function draftPickTime(cards) { return DRAFT_TIME_PICK * cards; }

// bornes d'ouverture du jour (Data.getTodayDraftTimes)
function draftTimes() {
  const d = new Date();
  const open = new Date(d.getFullYear(), d.getMonth(), d.getDate(), DRAFT_TIME_OPEN, 0, 0);
  const close = new Date(d.getFullYear(), d.getMonth(), d.getDate(), DRAFT_TIME_CLOSE, 0, 0);
  return { open: open.getTime(), close: close.getTime() };
}

// la table n'a pas de contrainte d'unicité (uid, day) : on prend toujours la ligne la
// plus récente du jour et on la met à jour par son id.
async function loadDraft(uid) {
  const r = await pool.query(
    `SELECT id, state FROM mt_snake_drafts WHERE day=$1 AND state->>'uid'=$2
     ORDER BY id DESC LIMIT 1`, [today(), String(uid)]);
  if (!r.rowCount) return null;
  const st = r.rows[0].state;
  st._id = r.rows[0].id;
  return st;
}
async function saveDraft(state) {
  const id = state._id;
  const st = { ...state };
  delete st._id;
  await pool.query('UPDATE mt_snake_drafts SET state=$2 WHERE id=$1', [id, st]);
}

// pack de 10 cartes tirées comme un booster (C 60 / U 30 / R 10)
function newPack() {
  const a = [];
  for (let i = 0; i < DRAFT_PACK; i++) a.push(drawCard().idx);
  return a;
}

// Un bot prend la carte de plus fort mojo, en départageant au hasard : suffisant pour
// que les paquets qui circulent soient appauvris de façon crédible.
function botPick(pack) {
  let best = 0;
  for (let i = 1; i < pack.length; i++) {
    if (CARDS[pack[i]].mojo > CARDS[pack[best]].mojo) best = i;
  }
  return best;
}

function draftPublic(state, now) {
  return {
    step: state.step,
    timeLimit: state.timeLimit,
    cost: DRAFT_COST,
    playerMax: DRAFT_PLAYER_MAX,
    open: DRAFT_TIME_OPEN,
    close: DRAFT_TIME_CLOSE,
    prizes: DRAFT_PRIZES,
    round: state.round,
    pack: state.step === 'draft' ? state.players[0].pack : [],
    pickLimit: state.pickLimit,
    players: state.players.map((p, i) => ({
      id: i, name: p.name, rank: p.rank, bot: p.bot,
      cards: p.cards.length, packs: p.pack.length > 0 ? 1 : 0,
      score: p.score, cardDetails: p.cards,
    })),
  };
}

// état courant, sans inscription
app.get('/draft', auth, async (req, res) => {
  try {
    const now = Date.now();
    const { open, close } = draftTimes();
    let state = await loadDraft(req.uid);

    if (state && (state.step === 'draft' || state.step === 'play')) {
      return res.json(draftPublic(state, now));
    }
    // hors tournoi en cours : avant 18h on attend, entre 18h et 20h on peut s'inscrire
    const forced = state && state.forcedOpen;
    if (DRAFT_CLOSED && !forced) {
      return res.json({
        step: 'wait', closed: true, timeLimit: now + 86400e3,
        cost: DRAFT_COST, playerMax: DRAFT_PLAYER_MAX,
        open: DRAFT_TIME_OPEN, close: DRAFT_TIME_CLOSE, prizes: DRAFT_PRIZES,
        players: [], pack: [],
      });
    }
    if (forced || (now >= open && now < close)) {
      return res.json({
        step: 'subscribe', timeLimit: forced ? now + 3600e3 : close,
        cost: DRAFT_COST, playerMax: DRAFT_PLAYER_MAX,
        open: DRAFT_TIME_OPEN, close: DRAFT_TIME_CLOSE, prizes: DRAFT_PRIZES,
        players: [], pack: [],
      });
    }
    const next = now < open ? open : open + 86400e3;
    res.json({
      step: 'wait', timeLimit: next, cost: DRAFT_COST, playerMax: DRAFT_PLAYER_MAX,
      open: DRAFT_TIME_OPEN, close: DRAFT_TIME_CLOSE, prizes: DRAFT_PRIZES,
      players: [], pack: [],
    });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// inscription : 500 jetons, puis constitution de la table et distribution des packs
app.post('/draft/subscribe', auth, async (req, res) => {
  try {
    const now = Date.now();
    const { open, close } = draftTimes();
    let state = await loadDraft(req.uid);
    if (state && state.step !== 'done') return res.status(409).json({ error: 'already_in' });
    if (DRAFT_CLOSED && !(state && state.forcedOpen)) {
      return res.status(403).json({ error: 'closed' });
    }
    if (!(state && state.forcedOpen) && !(now >= open && now < close)) {
      return res.status(403).json({ error: 'closed' });
    }
    const pl = await ensurePlayer(req.uid);
    const deb = await pool.query('UPDATE users SET tokens = tokens - $2 WHERE uid = $1 AND tokens >= $2 RETURNING tokens',
      [req.uid, DRAFT_COST]);
    if (deb.rowCount === 0) return res.status(402).json({ error: 'nomoney' });

    const names = BOT_NAMES.filter(n => n.toLowerCase() !== String(req.userName).toLowerCase());
    const players = [{
      // _rank est une note affichée ×0,1 sur 3 caractères : les bots tirent 10..60,
      // on ramène le joueur sur la même échelle depuis son record.
      name: req.userName, bot: false,
      rank: Math.max(10, Math.min(60, 10 + Math.floor((pl.best_score || 0) / 5000))),
      cards: [], pack: newPack(), score: 0,
    }];
    for (let i = 1; i < DRAFT_PLAYER_MAX; i++) {
      players.push({
        name: names[i - 1], rank: 10 + Math.floor(Math.random() * 50), bot: true,
        cards: [], pack: newPack(), score: 0,
      });
    }
    state = {
      uid: req.uid, step: 'draft', round: 0,
      timeLimit: now + 30 * 60e3,
      pickLimit: now + draftPickTime(DRAFT_PACK),
      forcedOpen: state ? state.forcedOpen : false,
      players,
    };
    const ins = await pool.query(
      'INSERT INTO mt_snake_drafts (day, state) VALUES ($1,$2) RETURNING id', [today(), state]);
    state._id = ins.rows[0].id;
    const r = await pool.query('SELECT tokens FROM users WHERE uid=$1', [req.uid]);
    res.json({ ok: true, tokens: r.rows[0].tokens, draft: draftPublic(state, now) });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// le joueur choisit une carte : les bots choisissent aussi, puis les packs tournent
app.post('/draft/pick', auth, async (req, res) => {
  try {
    const now = Date.now();
    const state = await loadDraft(req.uid);
    if (!state || state.step !== 'draft') return res.status(409).json({ error: 'not_drafting' });

    const me = state.players[0];
    const idx = parseInt(req.body.card);
    let at = me.pack.indexOf(idx);
    if (at < 0) {
      // temps écoulé ou carte absente : on prend d'office, comme l'auto-pick du source
      if (me.pack.length === 0) return res.status(409).json({ error: 'empty_pack' });
      at = botPick(me.pack);
    }
    me.cards.push(me.pack.splice(at, 1)[0]);
    for (let i = 1; i < state.players.length; i++) {
      const p = state.players[i];
      if (p.pack.length) p.cards.push(p.pack.splice(botPick(p.pack), 1)[0]);
    }
    // rotation des paquets vers le voisin
    const packs = state.players.map(p => p.pack);
    for (let i = 0; i < state.players.length; i++) {
      state.players[i].pack = packs[(i - 1 + state.players.length) % state.players.length];
    }
    state.round++;

    if (state.players.every(p => p.pack.length === 0)) {
      state.step = 'play';
      // les 10 cartes draftées rejoignent la collection du joueur
      for (const c of me.cards) {
        await pool.query('INSERT INTO mt_snake_cards (uid, card) VALUES ($1,$2)', [req.uid, c]);
      }
      // les bots jouent leur score une fois pour toutes
      for (let i = 1; i < state.players.length; i++) {
        const p = state.players[i];
        p.score = Math.floor(2000 + Math.random() * 9000 + p.rank * 40);
      }
      state.timeLimit = now + 2 * 3600e3;
    } else {
      state.pickLimit = now + draftPickTime(state.players[0].pack.length);
    }
    await saveDraft(state);
    res.json(draftPublic(state, now));
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// ouvre le tournoi hors des heures réglementaires (test)
app.post('/admin/draft', auth, adminOnly, async (req, res) => {
  try {
    const uid = parseInt(req.body.uid);
    if (!Number.isFinite(uid)) return res.status(400).json({ error: 'bad_params' });
    await pool.query('DELETE FROM mt_snake_drafts WHERE day=$1 AND state->>\'uid\'=$2',
      [today(), String(uid)]);
    await pool.query('INSERT INTO mt_snake_drafts (day, state) VALUES ($1,$2)',
      [today(), { uid, step: 'done', forcedOpen: true, players: [], round: 0 }]);
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// Remise à zéro de la progression : parties, record, pokarans, encyclopéfruit, quêtes,
// historique/replays, tickets de tombola, bazar et tournoi du jour. La collection repart
// de la main de départ (sans quoi le joueur ne pourrait plus lancer de partie).
// Les JETONS ne sont PAS touchés : ils sont la monnaie du compte, commune aux jeux,
// et se règlent avec l'action dédiée.
app.post('/admin/reset', auth, adminOnly, async (req, res) => {
  try {
    const uid = parseInt(req.body.uid);
    if (!Number.isFinite(uid)) return res.status(400).json({ error: 'bad_params' });
    const exists = await pool.query('SELECT 1 FROM mt_snake_players WHERE uid=$1', [uid]);
    if (!exists.rowCount) return res.status(404).json({ error: 'unknown_player' });

    const del = {};
    for (const t of ['cards', 'fruits', 'quests', 'games', 'lottery', 'bazar']) {
      const r = await pool.query(`DELETE FROM mt_snake_${t} WHERE uid=$1`, [uid]);
      del[t] = r.rowCount;
    }
    // le tournoi stocke l'uid dans son état JSON, pas dans une colonne
    const d = await pool.query(`DELETE FROM mt_snake_drafts WHERE state->>'uid' = $1`, [String(uid)]);
    del.drafts = d.rowCount;

    await pool.query(
      'UPDATE mt_snake_players SET plays = 0, pokarans = 0, best_score = 0 WHERE uid=$1', [uid]);
    for (const id of START_CARDS) {
      await pool.query('INSERT INTO mt_snake_cards (uid, card) VALUES ($1,$2)', [uid, CARD_BY_ID[id].idx]);
    }
    res.json({ ok: true, deleted: del, startCards: START_CARDS.length });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// ===== Santé =====
app.get('/health', (req, res) => res.json({ ok: true }));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'server' });
});

const PORT = process.env.PORT || 3001;
initSessions().then(loadSettings).then(() => {
  app.listen(PORT, '127.0.0.1', () => console.log(`snake-server on ${PORT}`));
}).catch(e => {
  console.error('initSessions failed', e);
  process.exit(1);
});
