-- Staff, and drafts of the store's content (worker/staff.js, worker/catalog.js).
--
-- Admins and mods, added in admin mode's Staff tab (owners are the ADMINS var, not here).
CREATE TABLE roles (
  user_id TEXT PRIMARY KEY,        -- their Twitch user id
  login TEXT NOT NULL,             -- their Twitch login and name, when they were added
  display_name TEXT NOT NULL,
  role TEXT NOT NULL,              -- admin or mod (src/roles.js)
  added_by TEXT NOT NULL,          -- whoever added them (Twitch user id)
  added_at INTEGER NOT NULL
);

-- On brutalbuster.com, changes to the content go into a copy of its tables first (the
-- draft), and go live when an owner or admin approves it. The same columns as 0005's.
CREATE TABLE draft_prize_sets (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, label TEXT, backsplash TEXT,
  created_by TEXT, created_at INTEGER, updated_by TEXT, updated_at INTEGER
);
CREATE TABLE draft_prize_items (
  id TEXT PRIMARY KEY, set_id TEXT NOT NULL, name TEXT NOT NULL, file TEXT NOT NULL,
  premium INTEGER NOT NULL DEFAULT 0, retired_at INTEGER, retired_by TEXT,
  created_by TEXT, created_at INTEGER, updated_by TEXT, updated_at INTEGER
);
CREATE TABLE draft_machines (
  id TEXT PRIMARY KEY, mode TEXT NOT NULL, sets TEXT, set_id TEXT, from_date TEXT, until_date TEXT,
  backsplash INTEGER NOT NULL DEFAULT 0, updated_by TEXT, updated_at INTEGER
);
CREATE TABLE draft_boards (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, pins TEXT NOT NULL, image TEXT, date TEXT,
  rotation INTEGER NOT NULL DEFAULT 1, created_by TEXT, created_at INTEGER, updated_by TEXT, updated_at INTEGER
);
CREATE TABLE draft_backdrops (
  id TEXT PRIMARY KEY, file TEXT NOT NULL, frequency TEXT NOT NULL DEFAULT 'normal',
  created_by TEXT, created_at INTEGER, updated_by TEXT, updated_at INTEGER
);
-- The draft's `content` row (the radio, and a version each change bumps), and who started
-- it and when. A draft exists while this row does.
CREATE TABLE draft_content (
  id TEXT PRIMARY KEY,             -- 'custom'
  body TEXT NOT NULL,
  version INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT,
  started_by TEXT,
  started_at INTEGER,
  based_on INTEGER                 -- the live version it was copied from
);

-- Every draft put live or thrown away: who, when, and who'd worked on it.
CREATE TABLE draft_log (
  at INTEGER NOT NULL,
  by TEXT NOT NULL,
  action TEXT NOT NULL,            -- approved, discarded, or published (from staging, into the draft)
  started_by TEXT,
  changes INTEGER                  -- how many saves went into it
);
