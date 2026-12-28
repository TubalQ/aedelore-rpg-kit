ALTER TABLE "campaign_items" ADD COLUMN IF NOT EXISTS "shop_price" text;--> statement-breakpoint
ALTER TABLE "campaign_items" ADD COLUMN IF NOT EXISTS "shop_stock" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "campaign_items" ADD COLUMN IF NOT EXISTS "shop_included" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- contract: the code before this migration does not depend on what this step changes.
ALTER TABLE "campaign_items" DROP CONSTRAINT IF EXISTS "campaign_items_shop_stock_check";--> statement-breakpoint
ALTER TABLE "campaign_items" ADD CONSTRAINT "campaign_items_shop_stock_check" CHECK ("campaign_items"."shop_stock" BETWEEN 0 AND 999);--> statement-breakpoint
-- contract: the code before this migration does not depend on what this step changes.
ALTER TABLE "campaign_items" DROP CONSTRAINT IF EXISTS "campaign_items_shop_price_size";--> statement-breakpoint
ALTER TABLE "campaign_items" ADD CONSTRAINT "campaign_items_shop_price_size" CHECK ("campaign_items"."shop_price" IS NULL OR char_length("campaign_items"."shop_price") <= 40);--> statement-breakpoint
-- contract: the code before this migration does not depend on what this step changes.
ALTER TABLE "campaign_items" DROP CONSTRAINT IF EXISTS "campaign_items_shop_included_check";--> statement-breakpoint
ALTER TABLE "campaign_items" ADD CONSTRAINT "campaign_items_shop_included_check" CHECK (NOT "campaign_items"."shop_included" OR ("campaign_items"."shop_price" IS NOT NULL AND "campaign_items"."kind" = 'equipment'));--> statement-breakpoint
-- contract: the code before this migration does not depend on what this step changes.
ALTER TABLE "campaign_shop_log" DROP CONSTRAINT IF EXISTS "campaign_shop_log_kind_check";--> statement-breakpoint
ALTER TABLE "campaign_shop_log" ADD CONSTRAINT "campaign_shop_log_kind_check" CHECK ("campaign_shop_log"."kind" IN ('weapon', 'ammunition', 'armor', 'shield', 'potion', 'equipment'));
