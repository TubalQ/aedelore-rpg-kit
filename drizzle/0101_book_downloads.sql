CREATE TABLE "book_downloads" (
	"day" date PRIMARY KEY NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "book_downloads_count_check" CHECK ("book_downloads"."count" >= 0)
);
