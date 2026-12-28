ALTER TABLE "campaigns" ADD COLUMN "catalog_status" text;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "catalog_lang" text;--> statement-breakpoint
ALTER TABLE "wiki_books" ADD COLUMN "lists_ready_campaigns" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_campaigns_catalog_status" ON "campaigns" USING btree ("catalog_status") WHERE "campaigns"."catalog_status" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_catalog_status_check" CHECK ("campaigns"."catalog_status" IN ('draft', 'published'));--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_catalog_lang_check" CHECK ("campaigns"."catalog_lang" IN ('sv', 'en'));--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_catalog_lang_set" CHECK (("campaigns"."catalog_status" IS NULL) = ("campaigns"."catalog_lang" IS NULL));--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_catalog_no_share_code" CHECK ("campaigns"."catalog_status" IS NULL OR "campaigns"."share_code" IS NULL);