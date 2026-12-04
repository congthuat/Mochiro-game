-- 000: the base tables (players, runner profiles, runs, tickets, ledger, top-ups, accounts,
-- sessions, challenges, race results). Production already has them; this file exists so a
-- fresh database (CI, a new environment) starts from the same shape. Safe to run twice.


CREATE TABLE IF NOT EXISTS public.arc_accounts (
    id integer NOT NULL,
    address text NOT NULL,
    method text DEFAULT 'wallet'::text NOT NULL,
    google_sub text,
    email text,
    display_name text,
    wallet_kind text DEFAULT 'eoa'::text NOT NULL,
    created_at timestamp without time zone DEFAULT now(),
    last_seen_at timestamp without time zone DEFAULT now()
);

CREATE SEQUENCE IF NOT EXISTS public.arc_accounts_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.arc_accounts_id_seq OWNED BY public.arc_accounts.id;

CREATE TABLE IF NOT EXISTS public.arc_challenges (
    nonce text NOT NULL,
    address text NOT NULL,
    message text NOT NULL,
    created_at timestamp without time zone DEFAULT now(),
    expires_at timestamp without time zone NOT NULL,
    consumed_at timestamp without time zone,
    ip text
);

CREATE TABLE IF NOT EXISTS public.arc_sessions (
    token text NOT NULL,
    account_id integer NOT NULL,
    created_at timestamp without time zone DEFAULT now(),
    expires_at timestamp without time zone NOT NULL
);

CREATE TABLE IF NOT EXISTS public.players (
    id integer NOT NULL,
    client_id text NOT NULL,
    name text DEFAULT 'Guardian'::text NOT NULL,
    best_score integer DEFAULT 0 NOT NULL,
    total_score integer DEFAULT 0 NOT NULL,
    total_shards integer DEFAULT 0 NOT NULL,
    total_kills integer DEFAULT 0 NOT NULL,
    runs integer DEFAULT 0 NOT NULL,
    victories integer DEFAULT 0 NOT NULL,
    best_zone integer DEFAULT 1 NOT NULL,
    created_at timestamp without time zone DEFAULT now(),
    updated_at timestamp without time zone DEFAULT now()
);

CREATE SEQUENCE IF NOT EXISTS public.players_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.players_id_seq OWNED BY public.players.id;

CREATE TABLE IF NOT EXISTS public.race_results (
    match_id text NOT NULL,
    room text,
    winner_pid text,
    pids text DEFAULT ','::text NOT NULL,
    players text NOT NULL,
    rewarded boolean DEFAULT false NOT NULL,
    gold integer DEFAULT 0 NOT NULL,
    reason text,
    started_at timestamp without time zone,
    ended_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.runner_ledger (
    id integer NOT NULL,
    client_id text NOT NULL,
    delta integer NOT NULL,
    reason text NOT NULL,
    balance integer,
    created_at timestamp without time zone DEFAULT now()
);

CREATE SEQUENCE IF NOT EXISTS public.runner_ledger_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.runner_ledger_id_seq OWNED BY public.runner_ledger.id;

CREATE TABLE IF NOT EXISTS public.runner_profiles (
    id integer NOT NULL,
    client_id text NOT NULL,
    name text DEFAULT 'Runner'::text NOT NULL,
    best_score integer DEFAULT 0 NOT NULL,
    total_score integer DEFAULT 0 NOT NULL,
    total_coins integer DEFAULT 0 NOT NULL,
    best_distance integer DEFAULT 0 NOT NULL,
    best_combo integer DEFAULT 0 NOT NULL,
    runs integer DEFAULT 0 NOT NULL,
    bank integer DEFAULT 0 NOT NULL,
    unlocked text DEFAULT ','::text NOT NULL,
    up_magnet integer DEFAULT 0 NOT NULL,
    up_boost integer DEFAULT 0 NOT NULL,
    up_double integer DEFAULT 0 NOT NULL,
    up_ghost integer DEFAULT 0 NOT NULL,
    daily_streak integer DEFAULT 0 NOT NULL,
    daily_last text,
    quests_day text,
    quests_claimed text DEFAULT ','::text NOT NULL,
    season_claimed text,
    ach_claimed text DEFAULT ','::text NOT NULL,
    referred_by text,
    ref_paid boolean DEFAULT false NOT NULL,
    ref_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now(),
    updated_at timestamp without time zone DEFAULT now()
);

CREATE SEQUENCE IF NOT EXISTS public.runner_profiles_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.runner_profiles_id_seq OWNED BY public.runner_profiles.id;

CREATE TABLE IF NOT EXISTS public.runner_runs (
    id integer NOT NULL,
    client_id text NOT NULL,
    name text DEFAULT 'Runner'::text NOT NULL,
    score integer DEFAULT 0 NOT NULL,
    coins integer DEFAULT 0 NOT NULL,
    distance_m integer DEFAULT 0 NOT NULL,
    top_speed integer DEFAULT 0 NOT NULL,
    best_combo integer DEFAULT 0 NOT NULL,
    duration_s integer DEFAULT 0 NOT NULL,
    account_id integer,
    verified boolean DEFAULT false NOT NULL,
    flag text,
    difficulty text DEFAULT 'normal'::text NOT NULL,
    created_at timestamp without time zone DEFAULT now()
);

CREATE SEQUENCE IF NOT EXISTS public.runner_runs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.runner_runs_id_seq OWNED BY public.runner_runs.id;

CREATE TABLE IF NOT EXISTS public.runner_tickets (
    token text NOT NULL,
    client_id text NOT NULL,
    account_id integer,
    ip text,
    uses integer DEFAULT 0 NOT NULL,
    run_id integer,
    created_at timestamp without time zone DEFAULT now(),
    used_at timestamp without time zone
);

CREATE TABLE IF NOT EXISTS public.runner_topups (
    tx_hash text NOT NULL,
    client_id text NOT NULL,
    address text NOT NULL,
    pack text NOT NULL,
    usdc text NOT NULL,
    arc bigint NOT NULL,
    block_number bigint,
    created_at timestamp without time zone DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.runs (
    id integer NOT NULL,
    client_id text NOT NULL,
    name text DEFAULT 'Guardian'::text NOT NULL,
    score integer DEFAULT 0 NOT NULL,
    zone_reached integer DEFAULT 1 NOT NULL,
    shards integer DEFAULT 0 NOT NULL,
    kills integer DEFAULT 0 NOT NULL,
    duration_s integer DEFAULT 0 NOT NULL,
    victory boolean DEFAULT false NOT NULL,
    created_at timestamp without time zone DEFAULT now()
);

CREATE SEQUENCE IF NOT EXISTS public.runs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.runs_id_seq OWNED BY public.runs.id;

ALTER TABLE ONLY public.arc_accounts ALTER COLUMN id SET DEFAULT nextval('public.arc_accounts_id_seq'::regclass);

ALTER TABLE ONLY public.players ALTER COLUMN id SET DEFAULT nextval('public.players_id_seq'::regclass);

ALTER TABLE ONLY public.runner_ledger ALTER COLUMN id SET DEFAULT nextval('public.runner_ledger_id_seq'::regclass);

ALTER TABLE ONLY public.runner_profiles ALTER COLUMN id SET DEFAULT nextval('public.runner_profiles_id_seq'::regclass);

ALTER TABLE ONLY public.runner_runs ALTER COLUMN id SET DEFAULT nextval('public.runner_runs_id_seq'::regclass);

ALTER TABLE ONLY public.runs ALTER COLUMN id SET DEFAULT nextval('public.runs_id_seq'::regclass);

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'arc_accounts_address_key') THEN ALTER TABLE ONLY public.arc_accounts ADD CONSTRAINT arc_accounts_address_key UNIQUE (address); END IF; END $$;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'arc_accounts_google_sub_key') THEN ALTER TABLE ONLY public.arc_accounts ADD CONSTRAINT arc_accounts_google_sub_key UNIQUE (google_sub); END IF; END $$;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'arc_accounts_pkey') THEN ALTER TABLE ONLY public.arc_accounts ADD CONSTRAINT arc_accounts_pkey PRIMARY KEY (id); END IF; END $$;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'arc_challenges_pkey') THEN ALTER TABLE ONLY public.arc_challenges ADD CONSTRAINT arc_challenges_pkey PRIMARY KEY (nonce); END IF; END $$;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'arc_sessions_pkey') THEN ALTER TABLE ONLY public.arc_sessions ADD CONSTRAINT arc_sessions_pkey PRIMARY KEY (token); END IF; END $$;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'players_client_id_key') THEN ALTER TABLE ONLY public.players ADD CONSTRAINT players_client_id_key UNIQUE (client_id); END IF; END $$;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'players_pkey') THEN ALTER TABLE ONLY public.players ADD CONSTRAINT players_pkey PRIMARY KEY (id); END IF; END $$;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'race_results_pkey') THEN ALTER TABLE ONLY public.race_results ADD CONSTRAINT race_results_pkey PRIMARY KEY (match_id); END IF; END $$;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'runner_ledger_pkey') THEN ALTER TABLE ONLY public.runner_ledger ADD CONSTRAINT runner_ledger_pkey PRIMARY KEY (id); END IF; END $$;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'runner_profiles_client_id_key') THEN ALTER TABLE ONLY public.runner_profiles ADD CONSTRAINT runner_profiles_client_id_key UNIQUE (client_id); END IF; END $$;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'runner_profiles_pkey') THEN ALTER TABLE ONLY public.runner_profiles ADD CONSTRAINT runner_profiles_pkey PRIMARY KEY (id); END IF; END $$;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'runner_runs_pkey') THEN ALTER TABLE ONLY public.runner_runs ADD CONSTRAINT runner_runs_pkey PRIMARY KEY (id); END IF; END $$;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'runner_tickets_pkey') THEN ALTER TABLE ONLY public.runner_tickets ADD CONSTRAINT runner_tickets_pkey PRIMARY KEY (token); END IF; END $$;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'runner_topups_pkey') THEN ALTER TABLE ONLY public.runner_topups ADD CONSTRAINT runner_topups_pkey PRIMARY KEY (tx_hash); END IF; END $$;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'runs_pkey') THEN ALTER TABLE ONLY public.runs ADD CONSTRAINT runs_pkey PRIMARY KEY (id); END IF; END $$;

CREATE INDEX IF NOT EXISTS race_results_winner ON public.race_results USING btree (winner_pid, created_at);

