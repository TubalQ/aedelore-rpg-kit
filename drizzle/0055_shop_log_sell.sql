-- contract: the code before this migration does not depend on what this step changes.
ALTER TABLE "campaign_shop_log" DROP CONSTRAINT "campaign_shop_log_action_check";--> statement-breakpoint
ALTER TABLE "campaign_shop_log" ADD CONSTRAINT "campaign_shop_log_action_check" CHECK ("campaign_shop_log"."action" IN ('buy', 'repair', 'sell'));