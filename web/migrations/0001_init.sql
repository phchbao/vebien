CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Only a hash of the session token is stored.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_account_id ON sessions (account_id);
CREATE INDEX idx_sessions_expires_at ON sessions (expires_at);

CREATE TABLE designs (
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  version INTEGER NOT NULL,
  document TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  PRIMARY KEY (account_id, id)
);

CREATE TABLE pictures (
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  -- Unique per upload, so erasing an old object can never hit a newer upload of the same picture.
  object_key TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  used_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, id)
);

-- Objects to erase from storage. An upload is listed before it starts and unlisted once its row exists.
CREATE TABLE erasures (
  object_key TEXT PRIMARY KEY,
  erase_after INTEGER NOT NULL
);
CREATE INDEX idx_erasures_erase_after ON erasures (erase_after);

-- client_key is an account id or a keyed hash of a network address; day is YYYY-MM-DD in Vietnam.
CREATE TABLE usage_daily (
  client_key TEXT NOT NULL,
  day TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('generation', 'advice')),
  used INTEGER NOT NULL CHECK (used >= 0),
  PRIMARY KEY (client_key, day, kind)
);

-- Millionths of a US dollar, reserved before each AI request and settled afterwards.
CREATE TABLE ai_spend (
  month TEXT PRIMARY KEY,
  micro_usd INTEGER NOT NULL CHECK (micro_usd >= 0)
);

CREATE TABLE ai_reports (
  id TEXT PRIMARY KEY,
  reason TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
