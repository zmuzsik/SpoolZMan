// SpoolZMan database schema. Shared by server.js and migrate-from-spoolman.js.
// All statements are idempotent (IF NOT EXISTS).
const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS filaments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  vendor TEXT,
  material TEXT,
  density REAL NOT NULL DEFAULT 1.24,
  diameter REAL NOT NULL DEFAULT 1.75,
  weight REAL,                   -- net filament weight per spool (g), default for new spools
  price REAL,                    -- default price per spool, overridden by spools.price
  color_hex TEXT,                -- single color, no '#', e.g. 'FF8800'
  multi_color_hexes TEXT,        -- comma separated, e.g. 'FF0000,00FF00'
  multi_color_direction TEXT,    -- 'coaxial' | 'longitudinal'
  external_id TEXT,              -- SpoolmanDB id, used to detect already-imported filaments
  comment TEXT,                  -- shown on spools that have no comment of their own
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_filaments_external ON filaments(external_id);

CREATE TABLE IF NOT EXISTS spools (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  filament_id INTEGER NOT NULL REFERENCES filaments(id),
  price REAL,                    -- NULL = use filaments.price
  initial_weight REAL,           -- NULL = use filaments.weight
  used_weight REAL NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  comment TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  first_used TEXT,
  last_used TEXT
);
CREATE INDEX IF NOT EXISTS idx_spools_filament ON spools(filament_id);

CREATE TABLE IF NOT EXISTS usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  spool_id INTEGER NOT NULL REFERENCES spools(id),
  used_at TEXT,
  weight REAL,
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_usage_spool ON usage(spool_id);
CREATE INDEX IF NOT EXISTS idx_usage_used_at ON usage(used_at);  -- print job listing

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
`;

module.exports = { SCHEMA_SQL };
