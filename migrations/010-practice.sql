-- How much a set counts as practice of the exercise itself, apart from its muscles, where 1 is as
-- much as a full set for an average muscle. Recommendations bring back an exercise with practice
-- the longer it goes undone.
ALTER TABLE exercises ADD COLUMN practice REAL NOT NULL DEFAULT 0 CHECK (practice BETWEEN 0 AND 1);
