-- How long an opened bag stays open, its wiki sentence, and the bags opened
-- before the time limit, in the game this kit's platform was built for; the
-- kit does not ship that game or its players. This migration keeps its place
-- in the journal and changes nothing; a steal block without bagOpenMinutes
-- keeps a bag open for 5 minutes, a system sets the time in its seed or in
-- /system-admin, and a stored bag without its opening time reads as a spent
-- try.
SELECT 1;
