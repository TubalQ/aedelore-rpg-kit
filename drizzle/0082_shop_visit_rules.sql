-- The living shop's rules and merchants in the game this kit's platform was
-- built for; the kit does not ship that game. This migration keeps its place
-- in the journal and changes nothing; a shop block without these keys reads
-- the defaults (lib/domain/shop.ts) and has no merchants, and a system sets
-- them in its seed or in /system-admin.
SELECT 1;
