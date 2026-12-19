-- Schéma PostgreSQL du portage Snake (Twinoid).
-- Idempotent : peut être rejoué, et appliqué dans la même base que les autres jeux
-- (users et mt_sessions sont communs aux trois portages).
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f schema.sql

SET client_min_messages = warning;

-- users
CREATE SEQUENCE IF NOT EXISTS users_uid_seq START WITH 1 INCREMENT BY 1;
CREATE TABLE IF NOT EXISTS users (
    uid integer NOT NULL,
    login character varying NOT NULL,
    email character varying,
    hashed_secret character varying,
    disabled boolean DEFAULT false,
    created_at timestamp without time zone DEFAULT now(),
    tokens integer DEFAULT 400 NOT NULL,
    avatar text,
    lang text,
    rights jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT users_pkey PRIMARY KEY (uid),
    CONSTRAINT users_login_key UNIQUE (login),
    CONSTRAINT users_tokens_nonneg CHECK ((tokens >= 0))
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_key ON users USING btree (lower((email)::text));
CREATE UNIQUE INDEX IF NOT EXISTS users_login_lower_key ON users USING btree (lower((login)::text));

-- mt_sessions
CREATE TABLE IF NOT EXISTS mt_sessions (
    token text NOT NULL,
    uid integer NOT NULL,
    expires timestamp with time zone DEFAULT (now() + '30 days'::interval) NOT NULL,
    CONSTRAINT mt_sessions_pkey PRIMARY KEY (token)
);

-- mt_snake_anomalies
CREATE SEQUENCE IF NOT EXISTS mt_snake_anomalies_id_seq START WITH 1 INCREMENT BY 1;
CREATE TABLE IF NOT EXISTS mt_snake_anomalies (
    id integer DEFAULT nextval('mt_snake_anomalies_id_seq'::regclass) NOT NULL,
    uid integer NOT NULL,
    game integer,
    seen timestamp with time zone DEFAULT now() NOT NULL,
    reason text NOT NULL,
    stored integer,
    replayed integer,
    CONSTRAINT mt_snake_anomalies_pkey PRIMARY KEY (id)
);
ALTER SEQUENCE mt_snake_anomalies_id_seq OWNED BY mt_snake_anomalies.id;

-- mt_snake_daily_bonus
CREATE TABLE IF NOT EXISTS mt_snake_daily_bonus (
    day date NOT NULL,
    uid integer NOT NULL,
    amount integer NOT NULL,
    claimed timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mt_snake_daily_bonus_pkey PRIMARY KEY (day, uid)
);

-- mt_snake_daily_box
CREATE TABLE IF NOT EXISTS mt_snake_daily_box (
    day date NOT NULL,
    uid integer NOT NULL,
    kind text NOT NULL,
    amount integer,
    card integer,
    claimed timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mt_snake_daily_box_pkey PRIMARY KEY (day, uid)
);

-- mt_snake_daily_cards
CREATE TABLE IF NOT EXISTS mt_snake_daily_cards (
    day date NOT NULL,
    uid integer NOT NULL,
    slot integer NOT NULL,
    card integer NOT NULL,
    ord integer[] NOT NULL,
    claimed timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mt_snake_daily_cards_pkey PRIMARY KEY (day, uid)
);

-- mt_snake_drafts
CREATE SEQUENCE IF NOT EXISTS mt_snake_drafts_id_seq START WITH 1 INCREMENT BY 1;
CREATE TABLE IF NOT EXISTS mt_snake_drafts (
    id integer DEFAULT nextval('mt_snake_drafts_id_seq'::regclass) NOT NULL,
    day date NOT NULL,
    state jsonb NOT NULL,
    created timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mt_snake_drafts_pkey PRIMARY KEY (id)
);
ALTER SEQUENCE mt_snake_drafts_id_seq OWNED BY mt_snake_drafts.id;

-- mt_snake_lottery_draws
CREATE TABLE IF NOT EXISTS mt_snake_lottery_draws (
    day date NOT NULL,
    card integer NOT NULL,
    winner_uid integer,
    winner_name text,
    total_tickets integer DEFAULT 0 NOT NULL,
    CONSTRAINT mt_snake_lottery_draws_pkey PRIMARY KEY (day)
);

-- mt_snake_players
CREATE TABLE IF NOT EXISTS mt_snake_players (
    uid integer NOT NULL,
    plays integer DEFAULT 0 NOT NULL,
    pokarans integer DEFAULT 0 NOT NULL,
    best_score integer DEFAULT 0 NOT NULL,
    created timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mt_snake_players_pkey PRIMARY KEY (uid),
    CONSTRAINT mt_snake_players_uid_fkey FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

-- mt_snake_bazar
CREATE TABLE IF NOT EXISTS mt_snake_bazar (
    uid integer NOT NULL,
    day date NOT NULL,
    state jsonb NOT NULL,
    CONSTRAINT mt_snake_bazar_pkey PRIMARY KEY (uid, day),
    CONSTRAINT mt_snake_bazar_uid_fkey FOREIGN KEY (uid) REFERENCES mt_snake_players(uid) ON DELETE CASCADE
);

-- mt_snake_cards
CREATE SEQUENCE IF NOT EXISTS mt_snake_cards_id_seq START WITH 1 INCREMENT BY 1;
CREATE TABLE IF NOT EXISTS mt_snake_cards (
    id integer DEFAULT nextval('mt_snake_cards_id_seq'::regclass) NOT NULL,
    uid integer NOT NULL,
    card integer NOT NULL,
    used_on date,
    CONSTRAINT mt_snake_cards_pkey PRIMARY KEY (id),
    CONSTRAINT mt_snake_cards_uid_fkey FOREIGN KEY (uid) REFERENCES mt_snake_players(uid) ON DELETE CASCADE
);
ALTER SEQUENCE mt_snake_cards_id_seq OWNED BY mt_snake_cards.id;
CREATE INDEX IF NOT EXISTS mt_snake_cards_uid ON mt_snake_cards USING btree (uid);

-- mt_snake_fruits
CREATE TABLE IF NOT EXISTS mt_snake_fruits (
    uid integer NOT NULL,
    gid integer NOT NULL,
    eaten integer DEFAULT 0 NOT NULL,
    CONSTRAINT mt_snake_fruits_pkey PRIMARY KEY (uid, gid),
    CONSTRAINT mt_snake_fruits_uid_fkey FOREIGN KEY (uid) REFERENCES mt_snake_players(uid) ON DELETE CASCADE
);

-- mt_snake_games
CREATE SEQUENCE IF NOT EXISTS mt_snake_games_id_seq START WITH 1 INCREMENT BY 1;
CREATE TABLE IF NOT EXISTS mt_snake_games (
    id integer DEFAULT nextval('mt_snake_games_id_seq'::regclass) NOT NULL,
    uid integer NOT NULL,
    cards integer[] NOT NULL,
    seed integer NOT NULL,
    mode text DEFAULT 'arena'::text NOT NULL,
    started timestamp with time zone DEFAULT now() NOT NULL,
    finished timestamp with time zone,
    score integer,
    record bytea,
    playtime real,
    valid boolean DEFAULT true NOT NULL,
    CONSTRAINT mt_snake_games_pkey PRIMARY KEY (id),
    CONSTRAINT mt_snake_games_uid_fkey FOREIGN KEY (uid) REFERENCES mt_snake_players(uid) ON DELETE CASCADE
);
ALTER SEQUENCE mt_snake_games_id_seq OWNED BY mt_snake_games.id;
CREATE INDEX IF NOT EXISTS mt_snake_games_score ON mt_snake_games USING btree (score DESC) WHERE (finished IS NOT NULL);
CREATE INDEX IF NOT EXISTS mt_snake_games_uid ON mt_snake_games USING btree (uid);

-- mt_snake_lottery
CREATE TABLE IF NOT EXISTS mt_snake_lottery (
    day date NOT NULL,
    uid integer NOT NULL,
    tickets integer DEFAULT 0 NOT NULL,
    CONSTRAINT mt_snake_lottery_pkey PRIMARY KEY (day, uid),
    CONSTRAINT mt_snake_lottery_uid_fkey FOREIGN KEY (uid) REFERENCES mt_snake_players(uid) ON DELETE CASCADE
);

-- mt_snake_quests
CREATE TABLE IF NOT EXISTS mt_snake_quests (
    uid integer NOT NULL,
    quest integer NOT NULL,
    done_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mt_snake_quests_pkey PRIMARY KEY (uid, quest),
    CONSTRAINT mt_snake_quests_uid_fkey FOREIGN KEY (uid) REFERENCES mt_snake_players(uid) ON DELETE CASCADE
);

-- mt_snake_sessions
CREATE TABLE IF NOT EXISTS mt_snake_sessions (
    token text NOT NULL,
    uid integer NOT NULL,
    created timestamp with time zone DEFAULT now() NOT NULL,
    expires timestamp with time zone DEFAULT (now() + '30 days'::interval) NOT NULL,
    CONSTRAINT mt_snake_sessions_pkey PRIMARY KEY (token),
    CONSTRAINT mt_snake_sessions_uid_fkey FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

-- mt_snake_settings
CREATE TABLE IF NOT EXISTS mt_snake_settings (
    id integer NOT NULL,
    data jsonb NOT NULL,
    CONSTRAINT mt_snake_settings_pkey PRIMARY KEY (id)
);

