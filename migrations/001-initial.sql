CREATE TABLE exercises (
    id         INTEGER PRIMARY KEY,
    name       TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    kind       TEXT    NOT NULL CHECK (kind IN ('weighted', 'bodyweight', 'timed')),
    notes      TEXT,
    created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE TABLE exercise_images (
    exercise_id  INTEGER NOT NULL REFERENCES exercises (id) ON DELETE CASCADE,
    kind         TEXT    NOT NULL CHECK (kind IN ('photo', 'icon')),
    image        BLOB    NOT NULL,
    content_type TEXT    NOT NULL,
    created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (exercise_id, kind)
) STRICT;

CREATE TABLE entries (
    id          INTEGER PRIMARY KEY,
    exercise_id INTEGER NOT NULL REFERENCES exercises (id),
    day         TEXT    NOT NULL CHECK (date(day) IS day),
    notes       TEXT,
    created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE TABLE sets (
    id         INTEGER PRIMARY KEY,
    entry_id   INTEGER NOT NULL REFERENCES entries (id) ON DELETE CASCADE,
    position   INTEGER NOT NULL,
    weight_lb  REAL,
    reps       INTEGER,
    duration_s INTEGER,
    UNIQUE (entry_id, position)
) STRICT;

CREATE TABLE cardio (
    id          INTEGER PRIMARY KEY,
    machine     TEXT    NOT NULL CHECK (machine IN ('treadmill', 'stairstepper')),
    day         TEXT    NOT NULL CHECK (date(day) IS day),
    duration_s  INTEGER NOT NULL,
    level       INTEGER,
    steps       INTEGER,
    distance_mi REAL,
    speed_mph   REAL,
    incline_pct REAL,
    notes       TEXT,
    created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE TABLE weigh_ins (
    id         INTEGER PRIMARY KEY,
    day        TEXT    NOT NULL CHECK (date(day) IS day),
    weight_lb  REAL    NOT NULL,
    notes      TEXT,
    created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE TABLE day_notes (
    day        TEXT PRIMARY KEY CHECK (date(day) IS day),
    notes      TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;
