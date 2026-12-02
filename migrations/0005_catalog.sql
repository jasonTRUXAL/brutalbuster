-- The store's own content as records, edited in admin mode (worker/catalog.js) and
-- assembled for the game into the live list (worker/content.js): prize sets and their
-- items, how each machine picks its set, your Moose Droppings boards and backdrops. Each
-- says who made it and who last changed it, and when (Twitch user ids; ms). The `content`
-- row keeps the rest (the car radio) and the version every change bumps.

CREATE TABLE prize_sets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,              -- sticker, pin or figurine: its items, and which machines it can be in
  label TEXT,                      -- its capsule-machine label (an uploaded file), or none
  backsplash TEXT,                 -- its Moose Droppings backdrop, or none
  created_by TEXT, created_at INTEGER, updated_by TEXT, updated_at INTEGER
);

CREATE TABLE prize_items (
  id TEXT PRIMARY KEY,
  set_id TEXT NOT NULL REFERENCES prize_sets(id),
  name TEXT NOT NULL,
  file TEXT NOT NULL,              -- its picture (sticker, pin) or model (figurine)
  premium INTEGER NOT NULL DEFAULT 0,
  retired_at INTEGER, retired_by TEXT, -- out of its set and the machines; whoever has one keeps it
  created_by TEXT, created_at INTEGER, updated_by TEXT, updated_at INTEGER
);
CREATE INDEX prize_items_set ON prize_items(set_id);

CREATE TABLE machines (
  id TEXT PRIMARY KEY,             -- gacha-1 … gacha-4, droppings
  mode TEXT NOT NULL,              -- random (each month), rotate (each month, in order), fixed (from … until)
  sets TEXT,                       -- the rotation: set ids as JSON, in order
  set_id TEXT, from_date TEXT, until_date TEXT, -- fixed: the set and its dates (Pacific)
  backsplash INTEGER NOT NULL DEFAULT 0, -- Moose Droppings: its set's backdrop over the day's
  updated_by TEXT, updated_at INTEGER
);

CREATE TABLE boards (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  pins TEXT NOT NULL,              -- the nails, as JSON [[x, y], …] (only saved once they pass the check)
  image TEXT,                      -- its own backdrop, or none
  date TEXT,                       -- a day it's pinned to (Pacific), or none
  rotation INTEGER NOT NULL DEFAULT 1, -- takes turns with the generated boards (0: only on its date)
  created_by TEXT, created_at INTEGER, updated_by TEXT, updated_at INTEGER
);

CREATE TABLE backdrops (
  id TEXT PRIMARY KEY,
  file TEXT NOT NULL,
  frequency TEXT NOT NULL DEFAULT 'normal', -- more, normal, less, rare
  created_by TEXT, created_at INTEGER, updated_by TEXT, updated_at INTEGER
);
