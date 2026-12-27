-- Only synthetic quote state is retained. Opaque session and retry keys are hashed.
CREATE TABLE IF NOT EXISTS quotes (
  owner TEXT NOT NULL,
  ref TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0 AND revision <= 102),
  payload TEXT NOT NULL CHECK (length(payload) < 16384),
  expires_at INTEGER NOT NULL,
  attempt TEXT,
  PRIMARY KEY (owner, ref),
  UNIQUE (owner, attempt)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS quotes_expiry ON quotes(expires_at);
