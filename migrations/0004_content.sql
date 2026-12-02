-- The store's own content, live: the list of art, prizes, sets, boards and radio songs
-- (custom.json's shape), edited in admin mode on staging and published to brutalbuster.com
-- (worker/content.js). One row; until it's saved, the store uses the custom.json it was
-- built with. The files it names are in R2 (the MEDIA binding).
CREATE TABLE content (
  id TEXT PRIMARY KEY,           -- 'custom'
  body TEXT NOT NULL,            -- the list, as JSON
  version INTEGER NOT NULL,      -- bumped by every save (two admins at once, and the Worker's cache)
  updated_at INTEGER NOT NULL,
  updated_by TEXT                -- the admin's Twitch user id
);
