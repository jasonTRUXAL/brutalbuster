-- Tokens and prizes, decided by the server: a member's membership card and prize
-- collection are kept here, changed only by POST /api/act (worker/economy.js), which runs
-- the same rules as the game (src/economy.js). Every token earned or spent and every prize
-- won is written to the ledger.

CREATE TABLE economy (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  member TEXT NOT NULL,          -- the membership card (membership.js), as JSON
  prizes TEXT NOT NULL,          -- the prize collection (rewards.js Collection), as JSON
  tz TEXT,                       -- the member's time zone: where their days start
  tz_at INTEGER,                 -- when it last changed (it can only change once a week)
  watch_at INTEGER,              -- when lounge watching was last counted
  version INTEGER NOT NULL DEFAULT 0, -- bumped by every change (two tabs at once)
  updated_at INTEGER NOT NULL
);

CREATE TABLE ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  kind TEXT NOT NULL,            -- visit, watch, spend, admin… or 'prize'
  amount INTEGER NOT NULL,       -- tokens (+ earned, - spent; 0 for a prize)
  note TEXT                      -- what for (a prize: its id)
);
CREATE INDEX ledger_user ON ledger(user_id, at);

-- what members had saved from the browser so far moves over, and the browser can't save it any more
INSERT INTO economy (user_id, member, prizes, version, updated_at)
  SELECT u.id,
         COALESCE((SELECT value FROM saves WHERE user_id = u.id AND key = 'bb.member'), 'null'),
         COALESCE((SELECT value FROM saves WHERE user_id = u.id AND key = 'bb.prizes'), '{"items":{}}'),
         0, CAST(strftime('%s', 'now') AS INTEGER) * 1000
    FROM users u
   WHERE EXISTS (SELECT 1 FROM saves WHERE user_id = u.id AND key IN ('bb.member', 'bb.prizes'));
DELETE FROM saves WHERE key IN ('bb.member', 'bb.prizes');
