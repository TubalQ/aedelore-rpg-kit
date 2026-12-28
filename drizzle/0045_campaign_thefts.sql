CREATE TABLE "campaign_thefts" (
	"id" serial PRIMARY KEY NOT NULL,
	"campaign_id" integer NOT NULL,
	"thief_id" integer NOT NULL,
	"target_id" integer NOT NULL,
	"step" text NOT NULL,
	"item_name" text,
	"natural" integer NOT NULL,
	"skill" integer NOT NULL,
	"bonus" integer NOT NULL,
	"total" integer NOT NULL,
	"dc" integer NOT NULL,
	"success" boolean NOT NULL,
	"carried" boolean DEFAULT true NOT NULL,
	"target_seen_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "campaign_thefts_step_check" CHECK ("campaign_thefts"."step" IN ('open', 'take')),
	CONSTRAINT "campaign_thefts_item_name_size" CHECK (char_length("campaign_thefts"."item_name") <= 200)
);
--> statement-breakpoint
ALTER TABLE "campaign_thefts" ADD CONSTRAINT "campaign_thefts_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_thefts" ADD CONSTRAINT "campaign_thefts_thief_id_characters_id_fk" FOREIGN KEY ("thief_id") REFERENCES "public"."characters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_thefts" ADD CONSTRAINT "campaign_thefts_target_id_characters_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."characters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_campaign_thefts_campaign" ON "campaign_thefts" USING btree ("campaign_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_campaign_thefts_thief" ON "campaign_thefts" USING btree ("thief_id");--> statement-breakpoint
CREATE INDEX "idx_campaign_thefts_target_unseen" ON "campaign_thefts" USING btree ("target_id") WHERE "campaign_thefts"."target_seen_at" IS NULL AND NOT "campaign_thefts"."success";