-- How many times each prize-corner machine was played on each store day (Pacific,
-- droppings-physics.js dayNumber()): counted by POST /api/act for members' plays, read by
-- GET /api/plays for the play panel's "today" line. One small row per machine a day.
CREATE TABLE machine_plays (
  machine TEXT NOT NULL,
  day INTEGER NOT NULL,
  plays INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (machine, day)
);
