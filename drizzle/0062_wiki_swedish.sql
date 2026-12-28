ALTER TABLE "wiki_books" ADD COLUMN "title_sv" text;--> statement-breakpoint
ALTER TABLE "wiki_books" ADD COLUMN "description_sv" text;--> statement-breakpoint
ALTER TABLE "wiki_chapters" ADD COLUMN "title_sv" text;--> statement-breakpoint
ALTER TABLE "wiki_chapters" ADD COLUMN "description_sv" text;--> statement-breakpoint
ALTER TABLE "wiki_pages" ADD COLUMN "title_sv" text;--> statement-breakpoint
ALTER TABLE "wiki_pages" ADD COLUMN "summary_sv" text;--> statement-breakpoint
ALTER TABLE "wiki_pages" ADD COLUMN "content_sv" text;--> statement-breakpoint
ALTER TABLE "wiki_pages" ADD COLUMN "search_vector_sv" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('swedish', coalesce(title_sv, '')), 'A') || setweight(to_tsvector('swedish', coalesce(summary_sv, '')), 'B') || setweight(to_tsvector('swedish', coalesce(regexp_replace(public.wiki_strip_spoilers(content_sv), '<[^>]+>', ' ', 'g'), '')), 'C')) STORED;--> statement-breakpoint
CREATE INDEX "idx_wiki_pages_search_sv" ON "wiki_pages" USING gin ("search_vector_sv");--> statement-breakpoint
ALTER TABLE "wiki_books" ADD CONSTRAINT "wiki_books_sv_check" CHECK ("wiki_books"."description_sv" IS NULL OR "wiki_books"."title_sv" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "wiki_chapters" ADD CONSTRAINT "wiki_chapters_sv_check" CHECK ("wiki_chapters"."description_sv" IS NULL OR "wiki_chapters"."title_sv" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "wiki_pages" ADD CONSTRAINT "wiki_pages_sv_check" CHECK (("wiki_pages"."title_sv" IS NULL) = ("wiki_pages"."content_sv" IS NULL) AND ("wiki_pages"."summary_sv" IS NULL OR "wiki_pages"."title_sv" IS NOT NULL));