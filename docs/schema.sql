-- Reference relational schema mirroring Vridhi's embedded transactional store.
-- Use this when migrating Vridhi from the zero-dependency JSON+WAL store to PostgreSQL or SQLite.

CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT,
  cash_balance NUMERIC(18,2) NOT NULL DEFAULT 1000000,
  locked_margin NUMERIC(18,2) NOT NULL DEFAULT 0,
  realized_pnl NUMERIC(18,2) NOT NULL DEFAULT 0,
  total_deposits NUMERIC(18,2) NOT NULL DEFAULT 1000000,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE instruments (
  symbol TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  sub_category TEXT,
  exchange TEXT,
  sector TEXT,
  price NUMERIC(18,4) NOT NULL,
  prev_close NUMERIC(18,4) NOT NULL,
  day_change_pct NUMERIC(8,2) DEFAULT 0,
  lot_size INTEGER DEFAULT 1,
  fractional BOOLEAN DEFAULT FALSE,
  fundamentals_json JSONB,
  about TEXT
);

CREATE TABLE holdings (
  id TEXT PRIMARY KEY,
  account_id TEXT REFERENCES accounts(id),
  symbol TEXT REFERENCES instruments(symbol),
  category TEXT NOT NULL,
  quantity NUMERIC(18,4) NOT NULL,
  avg_price NUMERIC(18,4) NOT NULL,
  invested_value NUMERIC(18,2) NOT NULL,
  margin_blocked NUMERIC(18,2) DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE positions (
  id TEXT PRIMARY KEY,
  account_id TEXT REFERENCES accounts(id),
  symbol TEXT REFERENCES instruments(symbol),
  product TEXT NOT NULL DEFAULT 'MIS',
  quantity NUMERIC(18,4) NOT NULL,
  avg_price NUMERIC(18,4) NOT NULL,
  margin_blocked NUMERIC(18,2) DEFAULT 0,
  realized_pnl NUMERIC(18,2) DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  account_id TEXT REFERENCES accounts(id),
  symbol TEXT REFERENCES instruments(symbol),
  side TEXT NOT NULL,
  product TEXT NOT NULL,
  order_type TEXT NOT NULL,
  quantity NUMERIC(18,4) NOT NULL,
  filled_qty NUMERIC(18,4) DEFAULT 0,
  limit_price NUMERIC(18,4),
  trigger_price NUMERIC(18,4),
  avg_fill_price NUMERIC(18,4),
  gross_value NUMERIC(18,2),
  charges_json JSONB,
  net_amount NUMERIC(18,2),
  status TEXT NOT NULL,
  source TEXT NOT NULL,
  agent_name TEXT,
  idempotency_key TEXT UNIQUE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE transactions (
  id TEXT PRIMARY KEY,
  account_id TEXT REFERENCES accounts(id),
  type TEXT NOT NULL,
  symbol TEXT,
  order_id TEXT,
  amount NUMERIC(18,2) NOT NULL,
  direction TEXT NOT NULL,
  balance_after NUMERIC(18,2) NOT NULL,
  description TEXT,
  source TEXT,
  agent_name TEXT,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE sips (
  id TEXT PRIMARY KEY,
  account_id TEXT REFERENCES accounts(id),
  symbol TEXT REFERENCES instruments(symbol),
  amount NUMERIC(18,2) NOT NULL,
  frequency TEXT NOT NULL,
  day_of_month INTEGER NOT NULL,
  status TEXT NOT NULL,
  installments_completed INTEGER DEFAULT 0,
  total_invested NUMERIC(18,2) DEFAULT 0,
  next_run_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE ipo_applications (
  id TEXT PRIMARY KEY,
  account_id TEXT REFERENCES accounts(id),
  symbol TEXT REFERENCES instruments(symbol),
  lots INTEGER NOT NULL,
  lot_size INTEGER NOT NULL,
  quantity INTEGER NOT NULL,
  bid_price NUMERIC(18,2) NOT NULL,
  blocked_amount NUMERIC(18,2) NOT NULL,
  status TEXT NOT NULL,
  allotted_qty INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE fixed_deposits (
  id TEXT PRIMARY KEY,
  account_id TEXT REFERENCES accounts(id),
  symbol TEXT REFERENCES instruments(symbol),
  principal NUMERIC(18,2) NOT NULL,
  interest_rate_pct NUMERIC(6,2) NOT NULL,
  tenure_days INTEGER NOT NULL,
  maturity_amount NUMERIC(18,2) NOT NULL,
  maturity_date DATE NOT NULL,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE api_keys (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  scopes_json JSONB NOT NULL,
  max_order_value NUMERIC(18,2) DEFAULT 100000,
  max_daily_spend NUMERIC(18,2) DEFAULT 500000,
  daily_spend_used NUMERIC(18,2) DEFAULT 0,
  active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE agent_audit_log (
  id TEXT PRIMARY KEY,
  key_id TEXT REFERENCES api_keys(id),
  agent_name TEXT,
  method TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  action TEXT NOT NULL,
  symbol TEXT,
  status_code INTEGER NOT NULL,
  summary TEXT,
  latency_ms INTEGER,
  created_at TIMESTAMPTZ NOT NULL
);
