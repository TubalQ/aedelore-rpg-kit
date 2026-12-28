-- contract: the code before this migration does not depend on what this step changes.
ALTER TABLE "campaign_items" DROP CONSTRAINT "campaign_items_kind_check";--> statement-breakpoint
CREATE UNIQUE INDEX "idx_campaign_items_place_name" ON "campaign_items" USING btree ("campaign_id",lower(btrim("data" ->> 'name'))) WHERE "campaign_items"."kind" = 'place';--> statement-breakpoint
ALTER TABLE "campaign_items" ADD CONSTRAINT "campaign_items_kind_check" CHECK ("campaign_items"."kind" IN ('quest', 'equipment', 'npc', 'enemy', 'place'));