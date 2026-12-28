import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db/client";
import { bookDownloads } from "@/lib/db/schema";
import { BASE_LOCALE } from "@/lib/i18n/locales";
import { LOCALES, LocaleSchema, type Locale } from "@/lib/schemas/preferences";

// How many times the book has been downloaded, per day (UTC) and per language.
// Only the number: nothing about who downloaded it is stored.

/** The language whose number has a column of its own (count_sv), from before the count per language. */
const COLUMN_LANG: Locale = "sv";

export interface BookDownloadStats {
  total: number;
  /** Of the total, the Swedish book. */
  swedish: number;
  /** Of the total, each language's book. */
  byLanguage: Record<Locale, number>;
  last30Days: number;
  today: number;
}

const today = sql`(now() AT TIME ZONE 'UTC')::date`;

/**
 * One more download today of the book in `lang`, in one statement so two at
 * once are both counted: the day's total, count_sv for the Swedish book (which
 * the previous code version reads and writes) and the language's own number
 * in counts.
 */
export async function countBookDownload(lang: Locale): Promise<void> {
  const countSv = lang === COLUMN_LANG ? 1 : 0;
  await db
    .insert(bookDownloads)
    .values({ day: today, count: 1, countSv, counts: { [lang]: 1 } })
    .onConflictDoUpdate({
      target: bookDownloads.day,
      set: {
        count: sql`${bookDownloads.count} + 1`,
        countSv: sql`${bookDownloads.countSv} + ${countSv}::int`,
        counts: sql`${bookDownloads.counts} || jsonb_build_object(${lang}::text, coalesce((${bookDownloads.counts} ->> ${lang}::text)::int, 0) + 1)`,
      },
    });
}

const PerKeySchema = z.record(z.string(), z.number());
const ByLanguageSchema = z.record(LocaleSchema, z.number());

/**
 * Each language's downloads. The Swedish ones are count_sv, which every code
 * version writes; a third language's are its number in counts; the English
 * are the rest. So a day from before the count per language, or one where a
 * rolled-back version counted, is still right: that version knew only English
 * and Swedish.
 */
function byLanguage(total: number, swedish: number, perKey: Readonly<Record<string, number>>): Record<Locale, number> {
  const third = (key: string): boolean => key !== BASE_LOCALE && key !== COLUMN_LANG;
  const thirdTotal = Object.entries(perKey).reduce((sum, [key, n]) => (third(key) ? sum + n : sum), 0);
  const of = (lang: Locale): number => (lang === COLUMN_LANG ? swedish : lang === BASE_LOCALE ? total - swedish - thirdTotal : (perKey[lang] ?? 0));
  return ByLanguageSchema.parse(Object.fromEntries(LOCALES.map((lang) => [lang, of(lang)])));
}

export async function getBookDownloadStats(): Promise<BookDownloadStats> {
  const [row] = await db
    .select({
      total: sql<number>`coalesce(sum(${bookDownloads.count}), 0)::int`,
      swedish: sql<number>`coalesce(sum(${bookDownloads.countSv}), 0)::int`,
      last30Days: sql<number>`coalesce(sum(${bookDownloads.count}) FILTER (WHERE ${bookDownloads.day} > ${today} - 30), 0)::int`,
      today: sql<number>`coalesce(sum(${bookDownloads.count}) FILTER (WHERE ${bookDownloads.day} = ${today}), 0)::int`,
      perKey: sql<unknown>`(SELECT coalesce(jsonb_object_agg(s.key, s.n), '{}'::jsonb) FROM (SELECT e.key, sum(e.value::int)::int AS n FROM ${bookDownloads}, jsonb_each_text(${bookDownloads.counts}) e GROUP BY e.key) s)`,
    })
    .from(bookDownloads);
  const { perKey, ...numbers } = row;
  return { ...numbers, byLanguage: byLanguage(numbers.total, numbers.swedish, PerKeySchema.parse(perKey)) };
}
