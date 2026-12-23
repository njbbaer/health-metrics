-- How many places an exercise's plates go, each holding the same: 2 for both sides of a bar, 1 for
-- a single post, and 0 when it doesn't use plates.
ALTER TABLE exercises ADD COLUMN plate_sides INTEGER NOT NULL DEFAULT 0 CHECK (plate_sides IN (0, 1, 2));
