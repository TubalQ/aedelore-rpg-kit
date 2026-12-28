CREATE OR REPLACE FUNCTION public.wiki_derive_summary(html text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT
AS $fn$
SELECT CASE
  WHEN t = '' THEN NULL
  WHEN char_length(t) <= 300 THEN t
  ELSE coalesce(
    substring(left(t, 301) from '^(.*[.!?]["''\u201d\u2019)\u00bb]*) '),
    regexp_replace(coalesce(substring(left(t, 300) from '^(.*) '), left(t, 299)), '[ ,;:\u2013\u2014-]+$', '') || U&'\2026'
  )
END
FROM (
  SELECT btrim(regexp_replace(
    replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
    replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
      regexp_replace(regexp_replace(regexp_replace(regexp_replace(
        public.wiki_strip_spoilers(html),
        '<h[1-6](?:\s[^>]*)?>(?:[^<]|<(?!/h[1-6]\s*>))*</h[1-6]\s*>', ' ', 'gi'),
        '<table(?:\s[^>]*)?>(?:[^<]|<(?!/table\s*>))*</table\s*>', ' ', 'gi'),
        '</?(?:a|abbr|b|code|del|em|i|ins|kbd|mark|s|small|span|strike|strong|sub|sup|u)(?:\s[^>]*)?>', '', 'gi'),
        '<[^>]*>', ' ', 'g'),
      '&nbsp;', ' '), '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&#x27;', ''''), '&apos;', ''''),
      '&ndash;', U&'\2013'), '&mdash;', U&'\2014'), '&hellip;', U&'\2026'), '&lsquo;', U&'\2018'), '&rsquo;', U&'\2019'),
      '&ldquo;', U&'\201C'), '&rdquo;', U&'\201D'), '&aring;', U&'\00E5'), '&auml;', U&'\00E4'), '&ouml;', U&'\00F6'),
      '&Aring;', U&'\00C5'), '&Auml;', U&'\00C4'), '&Ouml;', U&'\00D6'), '&eacute;', U&'\00E9'), '&amp;', '&'),
    '[\t\n\v\f\r \u00a0]+', ' ', 'g'), ' ') AS t
) s
$fn$;
--> statement-breakpoint
DO $wiki_summaries$
DECLARE pages int;
BEGIN
  UPDATE wiki_pages
     SET summary = public.wiki_derive_summary(content),
         summary_sv = public.wiki_derive_summary(content_sv)
   WHERE summary IS DISTINCT FROM public.wiki_derive_summary(content)
      OR summary_sv IS DISTINCT FROM public.wiki_derive_summary(content_sv);
  GET DIAGNOSTICS pages = ROW_COUNT;
  RAISE NOTICE 'data: wiki summaries derived from the text: % pages', pages;
END $wiki_summaries$;
