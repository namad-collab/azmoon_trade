-- PostgreSQL foundation schema for Azmoon Trade.
-- Apply through a migration tool in the production application; not used by index.html.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TYPE user_role AS ENUM ('user','organizer','admin');
CREATE TYPE challenge_status AS ENUM ('draft','pending_review','published','rejected','running','finished','cancelled');
CREATE TYPE account_mode AS ENUM ('practice','exam');
CREATE TYPE trade_side AS ENUM ('long','short');
CREATE TYPE trade_status AS ENUM ('open','closed','cancelled');
CREATE TYPE participant_status AS ENUM ('registered','active','passed','failed','disqualified');

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  display_name text NOT NULL,
  role user_role NOT NULL DEFAULT 'user',
  organizer_approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL REFERENCES users(id),
  reviewed_by uuid REFERENCES users(id),
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  status challenge_status NOT NULL DEFAULT 'draft',
  symbol text NOT NULL,
  allowed_timeframes text[] NOT NULL,
  starting_balance numeric(18,2) NOT NULL CHECK (starting_balance > 0),
  max_open_positions integer CHECK (max_open_positions IS NULL OR max_open_positions > 0),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  profit_target_pct numeric(8,3) NOT NULL CHECK (profit_target_pct > 0),
  daily_loss_limit_pct numeric(8,3) NOT NULL CHECK (daily_loss_limit_pct > 0),
  total_loss_limit_pct numeric(8,3) NOT NULL CHECK (total_loss_limit_pct > 0),
  floating_risk_limit_pct numeric(8,3),
  hide_symbol boolean NOT NULL DEFAULT false,
  hide_timeframe boolean NOT NULL DEFAULT false,
  hide_price_scale boolean NOT NULL DEFAULT false,
  rules_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);

CREATE TABLE accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  challenge_id uuid REFERENCES challenges(id),
  mode account_mode NOT NULL,
  initial_balance numeric(18,2) NOT NULL CHECK (initial_balance > 0),
  balance numeric(18,2) NOT NULL,
  equity numeric(18,2) NOT NULL,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE challenge_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  challenge_id uuid NOT NULL REFERENCES challenges(id),
  user_id uuid NOT NULL REFERENCES users(id),
  account_id uuid NOT NULL UNIQUE REFERENCES accounts(id),
  status participant_status NOT NULL DEFAULT 'registered',
  registered_at timestamptz NOT NULL DEFAULT now(),
  final_return_pct numeric(10,4),
  final_rank integer,
  UNIQUE (challenge_id,user_id)
);

CREATE TABLE trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id),
  symbol text NOT NULL,
  timeframe text NOT NULL,
  side trade_side NOT NULL,
  status trade_status NOT NULL DEFAULT 'open',
  quantity numeric(18,6) NOT NULL CHECK (quantity > 0),
  entry_price numeric(20,10) NOT NULL CHECK (entry_price > 0),
  stop_loss numeric(20,10),
  take_profit numeric(20,10),
  exit_price numeric(20,10),
  realized_pnl numeric(18,2),
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  CHECK (stop_loss IS NULL OR stop_loss > 0),
  CHECK (take_profit IS NULL OR take_profit > 0)
);

CREATE INDEX trades_account_opened_idx ON trades(account_id,opened_at DESC);
CREATE INDEX challenge_status_dates_idx ON challenges(status,starts_at,ends_at);
CREATE INDEX participants_challenge_rank_idx ON challenge_participants(challenge_id,final_rank);

CREATE TABLE trade_events (
  id bigserial PRIMARY KEY,
  trade_id uuid NOT NULL REFERENCES trades(id),
  actor_user_id uuid REFERENCES users(id),
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
  id bigserial PRIMARY KEY,
  actor_user_id uuid REFERENCES users(id),
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Keep historical market data on the server. Do not expose future rows to exam clients.
CREATE TABLE market_candles (
  symbol text NOT NULL,
  timeframe text NOT NULL,
  opened_at timestamptz NOT NULL,
  open numeric(20,10) NOT NULL,
  high numeric(20,10) NOT NULL,
  low numeric(20,10) NOT NULL,
  close numeric(20,10) NOT NULL,
  volume numeric(24,8),
  PRIMARY KEY(symbol,timeframe,opened_at),
  CHECK (high >= low AND high >= open AND high >= close AND low <= open AND low <= close)
);
