-- The membership card from Twitch: when a member started following the channel (their
-- "member since"), their subscription tier (PREMIUM for Tier 2, PLATINUM for Tier 3), and
-- when they joined Twitch (their member number, if they don't follow). Checked at sign-in
-- and again once a day, with Twitch's refresh token: kept here sealed (AES-GCM, with a key
-- derived from TWITCH_CLIENT_SECRET), so a copy of this table can't be used on Twitch.
ALTER TABLE users ADD COLUMN followed_at INTEGER;   -- ms; null if they don't follow
ALTER TABLE users ADD COLUMN sub_tier INTEGER;      -- 1, 2 or 3; 0 not subscribed; null not known
ALTER TABLE users ADD COLUMN twitch_since INTEGER;  -- ms: when their Twitch account was made
ALTER TABLE users ADD COLUMN checked_at INTEGER;    -- ms: when Twitch was last asked
ALTER TABLE users ADD COLUMN refresh TEXT;          -- the sealed refresh token
