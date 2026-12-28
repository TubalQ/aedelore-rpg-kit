ALTER TABLE "wiki_pages" ADD CONSTRAINT "wiki_pages_id_book_id_unique" UNIQUE("id","book_id");--> statement-breakpoint
CREATE TABLE "wiki_page_aliases" (
	"id" serial PRIMARY KEY NOT NULL,
	"book_id" integer NOT NULL,
	"slug" text NOT NULL,
	"page_id" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "wiki_page_aliases_slug_check" CHECK ("wiki_page_aliases"."slug" ~ '^[a-z0-9-]+$')
);
--> statement-breakpoint
ALTER TABLE "wiki_page_aliases" ADD CONSTRAINT "wiki_page_aliases_book_id_wiki_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."wiki_books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wiki_page_aliases" ADD CONSTRAINT "wiki_page_aliases_page_fk" FOREIGN KEY ("page_id","book_id") REFERENCES "public"."wiki_pages"("id","book_id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wiki_page_aliases_book_slug" ON "wiki_page_aliases" USING btree ("book_id","slug");--> statement-breakpoint
CREATE INDEX "idx_wiki_page_aliases_page" ON "wiki_page_aliases" USING btree ("page_id","book_id");
