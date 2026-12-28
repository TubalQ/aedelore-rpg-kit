-- The bestiary's game values belong to the game this kit's platform was built
-- for, and the kit does not ship that game. This migration keeps its place in
-- the journal and changes nothing; a new install gets its creatures kind from
-- its system's seed (scripts/seed-game-data.mjs).
SELECT 1;
