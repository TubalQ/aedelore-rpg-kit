-- contract: the code before this migration does not depend on what this step changes.
ALTER TABLE "campaigns" DROP CONSTRAINT "campaigns_catalog_lang_check";--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_catalog_lang_check" CHECK ("campaigns"."catalog_lang" IN ('sv', 'en', 'es'));