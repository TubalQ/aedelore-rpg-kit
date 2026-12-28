CREATE TABLE "campaign_shop_haggles" (
	"id" serial PRIMARY KEY NOT NULL,
	"campaign_id" integer NOT NULL,
	"character_id" integer NOT NULL,
	"visit" integer NOT NULL,
	"natural" integer NOT NULL,
	"skill" integer NOT NULL,
	"bonus" integer NOT NULL,
	"total" integer NOT NULL,
	"dc" integer NOT NULL,
	"success" boolean NOT NULL,
	"percent" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "campaign_shop_haggles_once" UNIQUE("campaign_id","character_id","visit")
);
--> statement-breakpoint
CREATE TABLE "campaign_shop_stock" (
	"id" serial PRIMARY KEY NOT NULL,
	"campaign_id" integer NOT NULL,
	"visit" integer NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"item_group" text DEFAULT '' NOT NULL,
	"list_base" bigint NOT NULL,
	"base" bigint NOT NULL,
	"stock" integer NOT NULL,
	"deal" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "campaign_shop_stock_item_unique" UNIQUE("campaign_id","kind","item_group","name"),
	CONSTRAINT "campaign_shop_stock_kind_check" CHECK ("campaign_shop_stock"."kind" IN ('weapon', 'ammunition', 'armor', 'shield', 'potion')),
	CONSTRAINT "campaign_shop_stock_name_size" CHECK (char_length("campaign_shop_stock"."name") <= 200),
	CONSTRAINT "campaign_shop_stock_item_group_size" CHECK (char_length("campaign_shop_stock"."item_group") <= 100),
	CONSTRAINT "campaign_shop_stock_list_base_check" CHECK ("campaign_shop_stock"."list_base" >= 0),
	CONSTRAINT "campaign_shop_stock_base_check" CHECK ("campaign_shop_stock"."base" >= 1),
	CONSTRAINT "campaign_shop_stock_stock_check" CHECK ("campaign_shop_stock"."stock" BETWEEN 0 AND 999)
);
--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "shop_visit" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "shop_merchant_id" text;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "shop_merchant_name" text;--> statement-breakpoint
ALTER TABLE "campaign_shop_haggles" ADD CONSTRAINT "campaign_shop_haggles_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_shop_haggles" ADD CONSTRAINT "campaign_shop_haggles_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_shop_stock" ADD CONSTRAINT "campaign_shop_stock_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_campaign_shop_haggles_character" ON "campaign_shop_haggles" USING btree ("character_id");--> statement-breakpoint
CREATE INDEX "idx_campaign_shop_stock_campaign" ON "campaign_shop_stock" USING btree ("campaign_id");--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_shop_merchant_id_size" CHECK (char_length("campaigns"."shop_merchant_id") <= 100);--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_shop_merchant_name_size" CHECK (char_length("campaigns"."shop_merchant_name") <= 100);--> statement-breakpoint
CREATE TRIGGER aedelore_notify AFTER INSERT OR UPDATE OR DELETE ON campaign_shop_stock
  FOR EACH ROW EXECUTE FUNCTION aedelore_notify_change('campaign_id');
--> statement-breakpoint
CREATE TRIGGER aedelore_notify AFTER INSERT OR UPDATE OR DELETE ON campaign_shop_haggles
  FOR EACH ROW EXECUTE FUNCTION aedelore_notify_change('campaign_id');
