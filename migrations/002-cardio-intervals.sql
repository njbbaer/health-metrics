-- Each interval runs from its start until the next one starts, or the last until the session ends.
CREATE TABLE cardio_intervals (
    cardio_id   INTEGER NOT NULL REFERENCES cardio (id) ON DELETE CASCADE,
    start_s     INTEGER NOT NULL CHECK (start_s >= 0),
    level       INTEGER,
    speed_mph   REAL,
    incline_pct REAL,
    PRIMARY KEY (cardio_id, start_s)
) STRICT;

INSERT INTO cardio_intervals (cardio_id, start_s, level, speed_mph, incline_pct)
    SELECT id, 0, level, speed_mph, incline_pct FROM cardio;

-- Steps and distance are worked out from the intervals instead.
ALTER TABLE cardio DROP COLUMN level;
ALTER TABLE cardio DROP COLUMN steps;
ALTER TABLE cardio DROP COLUMN distance_mi;
ALTER TABLE cardio DROP COLUMN speed_mph;
ALTER TABLE cardio DROP COLUMN incline_pct;
