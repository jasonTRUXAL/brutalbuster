-- Accounts: members sign in with Twitch, and what they've built up in the store (the
-- membership card, prizes, the car, the front-door keys) is kept here instead of in one
-- browser. Applied by `wrangler d1 migrations apply brutalbuster` (the deploy runs it
-- with --remote; run it with --local for wrangler dev).

-- One row per Twitch account that has signed in.
CREATE TABLE users (
  id TEXT PRIMARY KEY,           -- Twitch's user id
  login TEXT NOT NULL,           -- their Twitch login (lowercase)
  display_name TEXT NOT NULL,
  avatar TEXT,                   -- profile picture URL
  created_at INTEGER NOT NULL,   -- ms since the epoch
  last_seen_at INTEGER NOT NULL
);

-- Signed-in browsers. The cookie holds a random id; only its SHA-256 is kept here, so a
-- copy of this table can't be used to sign in.
CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

-- A member's saved progress: the same keys the game used to keep in localStorage
-- (bb.member, bb.prizes, …), one row each, so two devices saving different things
-- don't overwrite each other.
CREATE TABLE saves (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, key)
);
