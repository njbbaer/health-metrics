-- A hidden exercise is left out of the add screen and recommendations. Its entries are kept.
ALTER TABLE exercises ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1));
