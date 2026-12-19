-- A glyph names one of the icons drawn in templates/index.html. Exercises without one show a dumbbell.
ALTER TABLE exercises ADD COLUMN glyph TEXT;
