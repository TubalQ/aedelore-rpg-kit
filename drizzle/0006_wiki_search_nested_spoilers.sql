CREATE OR REPLACE FUNCTION public.wiki_strip_spoilers(html text) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
SET search_path = pg_catalog
AS $fn$
DECLARE
  open_re constant text := '<([a-z][a-z0-9-]*)\M[^>]*?\sclass\s*=\s*(?:"(?:[^"]*\s)?spoiler(?:\s[^"]*)?"|''(?:[^'']*\s)?spoiler(?:\s[^'']*)?''|spoiler(?=[\s/>]))[^>]*>';
  kept text := '';
  pos int := 1;
  start_at int;
  scan int;
  tag_re text;
  tag text;
  depth int;
BEGIN
  LOOP
    start_at := regexp_instr(html, open_re, pos, 1, 0, 'i');
    IF start_at = 0 THEN
      RETURN kept || substr(html, pos);
    END IF;
    kept := kept || substr(html, pos, start_at - pos) || ' ';
    tag_re := '</?' || lower(regexp_substr(html, open_re, start_at, 1, 'i', 1)) || '\M[^>]*>';
    scan := regexp_instr(html, open_re, start_at, 1, 1, 'i');
    depth := 1;
    WHILE depth > 0 LOOP
      tag := regexp_substr(html, tag_re, scan, 1, 'i');
      IF tag IS NULL THEN
        RETURN kept;
      END IF;
      scan := regexp_instr(html, tag_re, scan, 1, 1, 'i');
      depth := depth + CASE WHEN substr(tag, 2, 1) = '/' THEN -1 ELSE 1 END;
    END LOOP;
    pos := scan;
  END LOOP;
END;
$fn$;--> statement-breakpoint
-- contract: the code before this migration does not depend on what this step changes.
ALTER TABLE "wiki_pages" drop column "search_vector";--> statement-breakpoint
ALTER TABLE "wiki_pages" ADD COLUMN "search_vector" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', coalesce(title, '')), 'A') || setweight(to_tsvector('english', coalesce(summary, '')), 'B') || setweight(to_tsvector('english', coalesce(regexp_replace(public.wiki_strip_spoilers(content), '<[^>]+>', ' ', 'g'), '')), 'C')) STORED;--> statement-breakpoint
CREATE INDEX "idx_wiki_pages_search" ON "wiki_pages" USING gin ("search_vector");
