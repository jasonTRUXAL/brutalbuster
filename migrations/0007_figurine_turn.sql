-- A figurine's turn: degrees about its upright axis (0 to 359, clockwise seen from above),
-- set in admin mode to face an uploaded model the right way. prizeModel() turns it, so
-- everywhere it's shown agrees. 0 for everything that came before, and for stickers and pins.
ALTER TABLE prize_items ADD COLUMN turn INTEGER NOT NULL DEFAULT 0;
ALTER TABLE draft_prize_items ADD COLUMN turn INTEGER NOT NULL DEFAULT 0;
