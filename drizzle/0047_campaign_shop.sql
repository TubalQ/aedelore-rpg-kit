CREATE TABLE "campaign_shop_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"campaign_id" integer NOT NULL,
	"character_id" integer NOT NULL,
	"action" text NOT NULL,
	"kind" text NOT NULL,
	"item_name" text NOT NULL,
	"quantity" integer NOT NULL,
	"price" bigint NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "campaign_shop_log_action_check" CHECK ("campaign_shop_log"."action" IN ('buy', 'repair')),
	CONSTRAINT "campaign_shop_log_kind_check" CHECK ("campaign_shop_log"."kind" IN ('weapon', 'ammunition', 'armor', 'shield', 'potion')),
	CONSTRAINT "campaign_shop_log_item_name_size" CHECK (char_length("campaign_shop_log"."item_name") <= 200),
	CONSTRAINT "campaign_shop_log_quantity_check" CHECK ("campaign_shop_log"."quantity" > 0),
	CONSTRAINT "campaign_shop_log_price_check" CHECK ("campaign_shop_log"."price" >= 0)
);
--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "shop_size" text;--> statement-breakpoint
ALTER TABLE "campaign_shop_log" ADD CONSTRAINT "campaign_shop_log_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_shop_log" ADD CONSTRAINT "campaign_shop_log_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_campaign_shop_log_campaign" ON "campaign_shop_log" USING btree ("campaign_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_campaign_shop_log_character" ON "campaign_shop_log" USING btree ("character_id");--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_shop_size_check" CHECK ("campaigns"."shop_size" IN ('small', 'medium', 'large', 'custom'));