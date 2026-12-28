CREATE TABLE "system_data_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"system" text NOT NULL,
	"kind" text NOT NULL,
	"data" jsonb NOT NULL,
	"updated_at" timestamp NOT NULL,
	"changed_at" timestamp DEFAULT now() NOT NULL,
	"changed_by" uuid
);
--> statement-breakpoint
ALTER TABLE "system_data_history" ADD CONSTRAINT "system_data_history_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_system_data_history_system_kind" ON "system_data_history" USING btree ("system","kind","id");--> statement-breakpoint
-- contract: the code before this migration does not depend on what this step changes.
CREATE OR REPLACE FUNCTION system_data_keep_history() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  who text := current_setting('aedelore.changed_by', true);
BEGIN
  INSERT INTO system_data_history ("system", "kind", "data", "updated_at", "changed_by")
  VALUES (
    OLD."system", OLD."kind", OLD."data", OLD."updated_at",
    CASE WHEN who ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN who::uuid END
  );
  DELETE FROM system_data_history
  WHERE "system" = OLD."system" AND "kind" = OLD."kind"
    AND id < (
      SELECT min(id) FROM (
        SELECT id FROM system_data_history
        WHERE "system" = OLD."system" AND "kind" = OLD."kind"
        ORDER BY id DESC
        LIMIT 50
      ) AS kept
    );
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER system_data_keep_history_on_update AFTER UPDATE ON system_data
  FOR EACH ROW WHEN (OLD."data" IS DISTINCT FROM NEW."data")
  EXECUTE FUNCTION system_data_keep_history();
--> statement-breakpoint
CREATE TRIGGER system_data_keep_history_on_delete AFTER DELETE ON system_data
  FOR EACH ROW EXECUTE FUNCTION system_data_keep_history();
--> statement-breakpoint
ALTER TABLE "characters" ADD CONSTRAINT "characters_xp_check" CHECK ("characters"."xp_spent" >= 0 AND "characters"."xp" >= "characters"."xp_spent") NOT VALID;--> statement-breakpoint
ALTER TABLE "characters" VALIDATE CONSTRAINT "characters_xp_check";--> statement-breakpoint
ALTER TABLE "game_sessions" ADD CONSTRAINT "game_sessions_session_number_check" CHECK ("game_sessions"."session_number" > 0) NOT VALID;--> statement-breakpoint
ALTER TABLE "game_sessions" VALIDATE CONSTRAINT "game_sessions_session_number_check";--> statement-breakpoint
ALTER TABLE "system_data" ADD CONSTRAINT "system_data_data_size" CHECK (octet_length("system_data"."data"::text) <= 4194304) NOT VALID;--> statement-breakpoint
ALTER TABLE "system_data" VALIDATE CONSTRAINT "system_data_data_size";
