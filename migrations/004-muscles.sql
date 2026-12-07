-- The muscles that recommendations balance training across. Importance sets a muscle's share of
-- training relative to the others, where 1 is typical.
CREATE TABLE muscles (
    id         INTEGER PRIMARY KEY,
    name       TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    importance REAL    NOT NULL CHECK (importance > 0)
) STRICT;

-- About how many minutes a set takes, including rest. Recommendations score exercises per minute.
ALTER TABLE exercises ADD COLUMN minutes_per_set REAL NOT NULL DEFAULT 2 CHECK (minutes_per_set > 0);

-- How much one set of an exercise counts as a set for a muscle, where 1 is a full set.
CREATE TABLE exercise_muscles (
    exercise_id INTEGER NOT NULL REFERENCES exercises (id) ON DELETE CASCADE,
    muscle_id   INTEGER NOT NULL REFERENCES muscles (id),
    fraction    REAL    NOT NULL CHECK (fraction > 0 AND fraction <= 1),
    PRIMARY KEY (exercise_id, muscle_id)
) STRICT;
