CREATE TABLE "wiki_translations" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"book_id" integer,
	"chapter_id" integer,
	"page_id" integer,
	"locale" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"summary" text,
	"content" text,
	"source_hash" text NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"search_vector" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector(CASE locale WHEN 'es' THEN 'pg_catalog.spanish'::regconfig WHEN 'de' THEN 'pg_catalog.german'::regconfig WHEN 'fr' THEN 'pg_catalog.french'::regconfig WHEN 'it' THEN 'pg_catalog.italian'::regconfig WHEN 'pt' THEN 'pg_catalog.portuguese'::regconfig WHEN 'nl' THEN 'pg_catalog.dutch'::regconfig WHEN 'da' THEN 'pg_catalog.danish'::regconfig WHEN 'no' THEN 'pg_catalog.norwegian'::regconfig WHEN 'fi' THEN 'pg_catalog.finnish'::regconfig ELSE 'pg_catalog.simple'::regconfig END, coalesce(title, '')), 'A') || setweight(to_tsvector(CASE locale WHEN 'es' THEN 'pg_catalog.spanish'::regconfig WHEN 'de' THEN 'pg_catalog.german'::regconfig WHEN 'fr' THEN 'pg_catalog.french'::regconfig WHEN 'it' THEN 'pg_catalog.italian'::regconfig WHEN 'pt' THEN 'pg_catalog.portuguese'::regconfig WHEN 'nl' THEN 'pg_catalog.dutch'::regconfig WHEN 'da' THEN 'pg_catalog.danish'::regconfig WHEN 'no' THEN 'pg_catalog.norwegian'::regconfig WHEN 'fi' THEN 'pg_catalog.finnish'::regconfig ELSE 'pg_catalog.simple'::regconfig END, coalesce(summary, '')), 'B') || setweight(to_tsvector(CASE locale WHEN 'es' THEN 'pg_catalog.spanish'::regconfig WHEN 'de' THEN 'pg_catalog.german'::regconfig WHEN 'fr' THEN 'pg_catalog.french'::regconfig WHEN 'it' THEN 'pg_catalog.italian'::regconfig WHEN 'pt' THEN 'pg_catalog.portuguese'::regconfig WHEN 'nl' THEN 'pg_catalog.dutch'::regconfig WHEN 'da' THEN 'pg_catalog.danish'::regconfig WHEN 'no' THEN 'pg_catalog.norwegian'::regconfig WHEN 'fi' THEN 'pg_catalog.finnish'::regconfig ELSE 'pg_catalog.simple'::regconfig END, coalesce(regexp_replace(public.wiki_strip_spoilers(content), '<[^>]+>', ' ', 'g'), '')), 'C')) STORED,
	CONSTRAINT "wiki_translations_book_locale_unique" UNIQUE("book_id","locale"),
	CONSTRAINT "wiki_translations_chapter_locale_unique" UNIQUE("chapter_id","locale"),
	CONSTRAINT "wiki_translations_page_locale_unique" UNIQUE("page_id","locale"),
	CONSTRAINT "wiki_translations_kind_check" CHECK ("wiki_translations"."kind" IN ('book', 'chapter', 'page')),
	CONSTRAINT "wiki_translations_locale_check" CHECK ("wiki_translations"."locale" IN ('es')),
	CONSTRAINT "wiki_translations_target_check" CHECK (("wiki_translations"."kind" = 'book') = ("wiki_translations"."book_id" IS NOT NULL) AND ("wiki_translations"."kind" = 'chapter') = ("wiki_translations"."chapter_id" IS NOT NULL) AND ("wiki_translations"."kind" = 'page') = ("wiki_translations"."page_id" IS NOT NULL)),
	CONSTRAINT "wiki_translations_fields_check" CHECK (("wiki_translations"."kind" = 'page') = ("wiki_translations"."content" IS NOT NULL) AND ("wiki_translations"."kind" = 'page' OR "wiki_translations"."summary" IS NULL) AND ("wiki_translations"."kind" <> 'page' OR "wiki_translations"."description" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "wiki_translations" ADD CONSTRAINT "wiki_translations_book_id_wiki_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."wiki_books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wiki_translations" ADD CONSTRAINT "wiki_translations_chapter_id_wiki_chapters_id_fk" FOREIGN KEY ("chapter_id") REFERENCES "public"."wiki_chapters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wiki_translations" ADD CONSTRAINT "wiki_translations_page_id_wiki_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."wiki_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_wiki_translations_search" ON "wiki_translations" USING gin ("search_vector");