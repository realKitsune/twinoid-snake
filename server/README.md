# Snake — portage JS du jeu Flash de Motion Twin (muxxu)

- **Client** (statique) : `web/` → https://snake.kitsune.ovh/
- **Serveur** (Node + PostgreSQL) : `server/`, port **3001** (127.0.0.1)
- **Source d'origine** (Haxe/Flash, pour référence) : `<sources Flash>/Snake_flash/`

Les trois jeux du site (Snake, Intrusion, Fever) partagent la **même base** `kitsune`,
la **table `users`** (comptes), la table **`mt_sessions`** (cookie `mt_token` posé sur
`.kitsune.ovh`) et les **jetons** (`users.tokens`). Installer un jeu seul fonctionne ;
installer les trois sur le même domaine donne un compte unique.

## 1. Prérequis

| Composant | Version testée | Rôle |
|---|---|---|
| Debian | 13 | hôte |
| Node.js | 20.x | serveur API (`server.js`) |
| PostgreSQL | 17 | base `kitsune` |
| Apache 2.4 | + `mod_proxy`, `mod_proxy_http`, `mod_rewrite`, `mod_headers`, `mod_ssl` | sert le client, proxifie `/api/` |
| Certificat TLS | Let's Encrypt (`certbot`) | HTTPS obligatoire (cookie `Secure`) |
| Python 3 + Pillow | 3.13 / 12 | outillage (publication, vignettes de cartes, polices) |

Paquets npm (voir `package.json`) : `express`, `pg`, `bcryptjs`, `canvas`
(node-canvas : rejeu headless des scores pour `verify_replay.mjs` et les scripts de
vérification visuelle ; nécessite `libcairo2`, `libpango-1.0-0`, `libjpeg62-turbo`,
`libgif7` — normalement fournis en binaire précompilé).

## 2. Base de données

```bash
sudo -u postgres createdb kitsune
sudo -u postgres psql -c "ALTER USER postgres PASSWORD '…';"   # ou un rôle dédié
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f server/schema.sql   # rejouable, commun aux 3 jeux
```

`schema.sql` contient `users`, `users_uid_seq`, `mt_sessions` et toutes les tables
`mt_snake_*` (joueurs, cartes, parties/replays, encyclopéfruit, quêtes, tombola, bazar,
tournois, bonus quotidiens, anomalies). Les tables nouvelles sont aussi créées
automatiquement au démarrage (`CREATE TABLE IF NOT EXISTS`), mais pas les historiques :
le schéma est la référence pour une base vierge.

Conventions des comptes (communes aux trois jeux) : `login` stocké **en minuscules**,
mot de passe comparé **en majuscules** (héritage du site d'origine) et haché en bcrypt
(`$2y$` accepté, réécrit `$2b$`). `uid 0` = compte d'administration (`ADMIN_UID`).
Nouveaux comptes : `nextval('users_uid_seq')`, 400 jetons de départ.

## 3. Serveur

```bash
cd server/
npm install
cp .env.example .env        # puis renseigner DATABASE_URL
~/scripts/start_snake_server.sh     # lance `PORT=3001 node server.js` en arrière-plan
tail -f logs/snake-server.log
```

Variables d'environnement (`.env`, lu par `dotenv`-maison dans `server.js`) :

| Variable | Défaut | Rôle |
|---|---|---|
| `DATABASE_URL` | — (obligatoire) | `postgresql://user:pass@localhost:5432/kitsune` |
| `PORT` | 3001 | port d'écoute (127.0.0.1 seulement) |
| `COOKIE_DOMAIN` | `.kitsune.ovh` | domaine du cookie de session `mt_token` |
| `MAIL_SMTP_HOST/PORT/SECURE/USER/PASS` | vides | envoi de mails (inscription) ; sans hôte, `sendMail` est un stub |

Redémarrage : tuer le processus `node server.js` dont le cwd est `snake-server`
(`pkill -f` sur la ligne de commande tue aussi son propre shell — préférer
`kill $(pgrep -x node | while read p; do [ "$(readlink /proc/$p/cwd)" = server/ ] && echo $p; done)`),
puis relancer `./start.sh` (il ne relance pas si le serveur tourne déjà).
Pas d'unité systemd : le script utilise `setsid`.

## 4. Serveur web (Apache / nginx)

Voir les modèles prêts à adapter dans [`deploy/`](../deploy/) et la section « Serveur web » du README principal.

## 5. Publication du client (IMPORTANT)

Le site est derrière **Cloudflare**, qui cache js/css/png ~4 h. Après **toute**
modification de `js/` ou `css/site.css` :

```bash
python3 server/bust_cache.py
```

Le script copie `js/` → `js-<hash>/`, `css/site.css` → `css/site-<hash>.css`, réécrit
les pages HTML et supprime les anciennes copies. Éditer toujours les **sources**
(`js/`, `css/site.css`), jamais les dossiers versionnés. Les images modifiables
(cartes) portent un `?v=<hash>` (`ASSET_V`) pour la même raison.

## 6. Outillage (Python, optionnel)

| Script | Rôle |
|---|---|
| `build_card_thumbs.py` | vignettes `img/cards_full/card_N.png` (cadre + illustration + rareté) depuis `cards_final.json` |
| `dev/install_card_art.py`, `dev/disco_art.py`, `dev/grotto_art.py`, `dev/build_card_props.py` | illustrations des cartes DISCO/GROTTO |
| `dev/make_pixel_ttf.py`, `dev/extract_swf_font.py` | polices pixel (`font/*.ttf`) depuis les atlas du SWF |
| `dev/make_kitsune_perso.py`, `dev/make_menu_bonus.py` | visuels de la page Bonus |
| `verify_replay.mjs` | rejeu d'une partie (`node verify_replay.mjs <gameId>`) |

Données : `cards_final.json` (serveur) et `js/data.js` (client) décrivent les 138 cartes
(133 sorties) — **modifier les deux ensemble**.

## 7. Sauvegarde / restauration

- Archive : `tar -czf snake_AAAAMMJJ.tar.gz --exclude=node_modules -C <racine du site>/ snake -C ~ snake-server`
- Base : `pg_dump kitsune -t users -t mt_sessions -t 'mt_snake_*' > snake.sql`
- Restauration : recopier `client/` et `server/`, `npm install`, `.env`, `psql -f`,
  `bust_cache.py`, `start_snake_server.sh`.
