ALTER TABLE "campaign_items" ADD COLUMN "data_bytes" integer GENERATED ALWAYS AS (octet_length(data::text)) STORED;--> statement-breakpoint
ALTER TABLE "characters" ADD COLUMN "data_bytes" integer GENERATED ALWAYS AS (octet_length(data::text)) STORED;--> statement-breakpoint
ALTER TABLE "game_sessions" ADD COLUMN "data_bytes" integer GENERATED ALWAYS AS (octet_length(data::text)) STORED;