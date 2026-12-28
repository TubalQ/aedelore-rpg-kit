ALTER TABLE "game_sessions" ADD COLUMN "started" boolean DEFAULT true NOT NULL;--> statement-breakpoint
DO $session_started$
DECLARE
  planned integer;
  kept integer;
BEGIN
  UPDATE game_sessions gs SET started = false
  WHERE gs.status = 'active' AND gs.started
    AND gs.id IS DISTINCT FROM (
      SELECT g2.id FROM game_sessions g2
      WHERE g2.campaign_id = gs.campaign_id AND g2.deleted_at IS NULL AND g2.status = 'active'
      ORDER BY g2.session_number DESC LIMIT 1
    );
  GET DIAGNOSTICS planned = ROW_COUNT;
  SELECT count(*) INTO kept FROM game_sessions WHERE status = 'active' AND started;
  RAISE NOTICE 'data: session states: % unlocked sessions planned, % unlocked sessions started', planned, kept;
END
$session_started$;
