-- The store's built-in "Store Pals" prizes (ids filler-*) were taken out of the game
-- (2026-12-03): only staff-made sets are prizes now. Take them out of every member's
-- collection and off their cars, as purge() in worker/catalog.js does for a deleted prize.
-- (The ledger keeps them: it's history.)
UPDATE economy
   SET prizes = json_set(prizes, '$.items', (SELECT json_group_object(key, json(value)) FROM json_each(economy.prizes, '$.items') WHERE key NOT LIKE 'filler-%')),
       version = version + 1
 WHERE EXISTS (SELECT 1 FROM json_each(economy.prizes, '$.items') WHERE key LIKE 'filler-%');

UPDATE saves
   SET value = (SELECT json_group_object(key, value) FROM json_each(saves.value) WHERE value NOT LIKE 'filler-%')
 WHERE key = 'bb.car' AND value LIKE '%"filler-%';
