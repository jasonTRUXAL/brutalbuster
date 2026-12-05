-- Uploaded files deleted in admin mode (worker/content.js): who, when, and which. The file
-- itself is gone from R2; this is what's left of it.
CREATE TABLE media_log (
  at INTEGER NOT NULL,
  by TEXT NOT NULL,                -- their Twitch user id
  action TEXT NOT NULL,            -- deleted
  file TEXT NOT NULL,              -- /media/<hash>.<ext>
  name TEXT,                       -- what it was called when it was uploaded
  folder TEXT
);
