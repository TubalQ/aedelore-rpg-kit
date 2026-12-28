-- contract: the code before this migration does not depend on what this step changes.
ALTER TABLE "campaign_items" DROP CONSTRAINT "campaign_items_kind_check";--> statement-breakpoint
ALTER TABLE "campaign_items" ADD CONSTRAINT "campaign_items_kind_check" CHECK ("campaign_items"."kind" IN ('quest', 'equipment', 'npc', 'enemy'));