CREATE FUNCTION public.wiki_hidden_text(html text) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
SET search_path = pg_catalog
AS $fn$
DECLARE
  open_re constant text := '<([a-z][a-z0-9-]*)\M[^>]*?\sclass\s*=\s*(?:"(?:[^"]*\s)?spoiler(?:\s[^"]*)?"|''(?:[^'']*\s)?spoiler(?:\s[^'']*)?''|spoiler(?=[\s/>]))[^>]*>';
  hidden text := '';
  pos int := 1;
  start_at int;
  tag_re text;
  tag text;
  depth int;
BEGIN
  <<blocks>>
  LOOP
    start_at := regexp_instr(html, open_re, pos, 1, 0, 'i');
    EXIT WHEN start_at = 0;
    tag_re := '</?' || lower(regexp_substr(html, open_re, start_at, 1, 'i', 1)) || '\M[^>]*>';
    pos := regexp_instr(html, open_re, start_at, 1, 1, 'i');
    depth := 1;
    WHILE depth > 0 LOOP
      tag := regexp_substr(html, tag_re, pos, 1, 'i');
      IF tag IS NULL THEN
        hidden := hidden || ' ' || substr(html, start_at);
        EXIT blocks;
      END IF;
      pos := regexp_instr(html, tag_re, pos, 1, 1, 'i');
      depth := depth + CASE WHEN substr(tag, 2, 1) = '/' THEN -1 ELSE 1 END;
    END LOOP;
    hidden := hidden || ' ' || substr(html, start_at, pos - start_at);
  END LOOP;
  RETURN public.wiki_plain_text(regexp_replace(regexp_replace(hidden,
    '<img\M[^>]*?\ssrc\s*=\s*("[^"]*"|''[^'']*''|[^\s>]+)[^>]*>', ' \1 ', 'gi'),
    '<(div\M[^>]*\sdata-game-table\s*=[^>]*)>', ' \1 ', 'gi'));
END;
$fn$;--> statement-breakpoint
-- contract: the code before this migration does not depend on what this step changes.
CREATE FUNCTION public.wiki_drop_outspoken_translations() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $fn$
BEGIN
  IF current_setting('wiki.translations_follow', true) IS DISTINCT FROM 'on'
     AND EXISTS (SELECT 1 FROM public.wiki_translations WHERE page_id = NEW.id)
     AND coalesce(public.wiki_hidden_text(OLD.content), '') <> coalesce(public.wiki_hidden_text(NEW.content), '') THEN
    DELETE FROM public.wiki_translations WHERE page_id = NEW.id;
  END IF;
  RETURN NULL;
END;
$fn$;--> statement-breakpoint
CREATE TRIGGER wiki_drop_outspoken_translations AFTER UPDATE OF content ON public.wiki_pages
FOR EACH ROW WHEN (OLD.content IS DISTINCT FROM NEW.content) EXECUTE FUNCTION public.wiki_drop_outspoken_translations();
