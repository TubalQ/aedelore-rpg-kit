CREATE OR REPLACE FUNCTION public.wiki_plain_text(html text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT
AS $fn$
SELECT btrim(regexp_replace(
  replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
  replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
    regexp_replace(regexp_replace(html,
      '</?(?:a|abbr|b|code|del|em|i|ins|kbd|mark|s|small|span|strike|strong|sub|sup|u)(?:\s[^>]*)?>', '', 'gi'),
      '<[^>]*>', ' ', 'g'),
    '&nbsp;', ' '), '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&#x27;', ''''), '&apos;', ''''),
    '&ndash;', U&'\2013'), '&mdash;', U&'\2014'), '&hellip;', U&'\2026'), '&lsquo;', U&'\2018'), '&rsquo;', U&'\2019'),
    '&ldquo;', U&'\201C'), '&rdquo;', U&'\201D'), '&aring;', U&'\00E5'), '&auml;', U&'\00E4'), '&ouml;', U&'\00F6'),
    '&Aring;', U&'\00C5'), '&Auml;', U&'\00C4'), '&Ouml;', U&'\00D6'), '&eacute;', U&'\00E9'), '&amp;', '&'),
  '[\t\n\v\f\r \u00a0]+', ' ', 'g'), ' ')
$fn$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.wiki_derive_summary(html text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT
AS $fn$
WITH body AS (
  SELECT regexp_replace(regexp_replace(public.wiki_strip_spoilers(html),
    '<h[1-6](?:\s[^>]*)?>(?:[^<]|<(?!/h[1-6]\s*>))*</h[1-6]\s*>', ' ', 'gi'),
    '<table(?:\s[^>]*)?>(?:[^<]|<(?!/table\s*>))*</table\s*>', ' ', 'gi') AS b
), prose AS (
  SELECT string_agg(l.t, ' ' ORDER BY l.n) AS t
  FROM body, LATERAL (
    SELECT s.n, s.line, public.wiki_plain_text(s.line) AS t
    FROM regexp_split_to_table(
      regexp_replace(regexp_replace(regexp_replace(body.b,
        '<li(?:\s[^>]*)?>(?:[^<]|<(?!/li\s*>))*</li\s*>', ' ', 'gi'),
        '<blockquote(?:\s[^>]*)?>(?:[^<]|<(?!/blockquote\s*>))*</blockquote\s*>', ' ', 'gi'),
        '<d[dt](?:\s[^>]*)?>(?:[^<]|<(?!/d[dt]\s*>))*</d[dt]\s*>', ' ', 'gi'),
      '<(?!/?(?:a|abbr|b|code|del|em|i|ins|kbd|mark|s|small|span|strike|strong|sub|sup|u)(?:\s[^>]*)?>)[^>]*>', 'i'
    ) WITH ORDINALITY AS s(line, n)
  ) l
  WHERE l.line !~* '^(?:\s|&nbsp;|<(?!(?:strong|b)[\s>])[^>]*>)*<(?:strong|b)(?:\s[^>]*)?>(?:[^<]|<(?!/(?:strong|b)\s*>))*(?::(?:\s|&nbsp;|</[^>]*>)*</(?:strong|b)\s*>|</(?:strong|b)\s*>(?:\s|&nbsp;)*:)'
    AND l.t ~ '[.!?\u2026]["''\u201d\u2019)\u00bb]*$'
    AND l.t !~ '^(?:[-*\u2022\u2013]|[0-9]+[.)]) '
), lines AS (
  SELECT string_agg(CASE WHEN l.t ~ '[.!?\u2026:;,]["''\u201d\u2019)\u00bb]*$' THEN l.t ELSE l.t || '.' END, ' ' ORDER BY l.n) AS t
  FROM body, LATERAL (
    SELECT s.n, public.wiki_plain_text(s.line) AS t
    FROM regexp_split_to_table(body.b,
      '<(?!/?(?:a|abbr|b|code|del|em|i|ins|kbd|mark|s|small|span|strike|strong|sub|sup|u)(?:\s[^>]*)?>)[^>]*>', 'i'
    ) WITH ORDINALITY AS s(line, n)
  ) l
  WHERE l.t <> ''
)
SELECT CASE
  WHEN t IS NULL THEN NULL
  WHEN char_length(t) <= 300 THEN t
  ELSE coalesce(
    substring(left(t, 301) from '^(.*[^0-9][.!?]["''\u201d\u2019)\u00bb]*) '),
    regexp_replace(coalesce(substring(left(t, 300) from '^(.*) '), left(t, 299)), '[ ,;:\u2013\u2014-]+$', '') || U&'\2026'
  )
END
FROM (SELECT coalesce(prose.t, lines.t) AS t FROM prose, lines) x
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
  RAISE NOTICE 'data: wiki summaries from prose: % pages', pages;
END $wiki_summaries$;
