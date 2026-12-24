-- What a set costs in time and energy is worked out from its exercise, replacing minutes per set.
ALTER TABLE exercises DROP COLUMN minutes_per_set;

-- Whether a set is done on one side and then the other.
ALTER TABLE exercises ADD COLUMN one_sided INTEGER NOT NULL DEFAULT 0 CHECK (one_sided IN (0, 1));

-- How much a set strains the whole body beyond the muscles it works, where 1 is a heavy squat or
-- deadlift.
ALTER TABLE exercises ADD COLUMN strain REAL NOT NULL DEFAULT 0 CHECK (strain BETWEEN 0 AND 1);

-- How big a muscle is, where 1 is the glutes or quads. Working a bigger muscle costs more.
ALTER TABLE muscles ADD COLUMN size REAL NOT NULL DEFAULT 0.3 CHECK (size > 0);
