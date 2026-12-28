import { createHash } from "node:crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { db } from "@/lib/db/client";
import { wikiBooks, wikiChapters, wikiPages, wikiTranslations } from "@/lib/db/schema";
import type { Locale } from "@/lib/schemas/preferences";
import type { WikiTranslationKind } from "@/lib/schemas/wiki";
import type { WikiEntry } from "@/lib/translations/file";
import { htmlDifference } from "@/lib/translations/html-shape";
import { deriveWikiSummary } from "@/lib/wiki/summary.mjs";

// Writing the wiki's texts in a further language (wiki_translations), for the
// operator command import-translations. The reader's side is in wiki.ts.

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * The fingerprint of the English a translation was made from: its title and
 * its text (a page's content, a book's or chapter's description). scripts/
 * admin.mjs (wiki-image) keeps the same one in SQL.
 */
export function wikiSourceHash(title: string, text: string | null): string {
  return createHash("sha256").update(`${title}\n${text ?? ""}`).digest("hex");
}

/** A live book, chapter or page in English. */
interface EnglishText {
  kind: WikiTranslationKind;
  id: number;
  /** "<book>", or "<book>/<chapter or page>". */
  address: string;
  title: string;
  text: string | null;
}

async function liveTexts(tx: Tx): Promise<EnglishText[]> {
  const live = isNull(wikiBooks.deletedAt);
  const books = await tx
    .select({ id: wikiBooks.id, address: wikiBooks.slug, title: wikiBooks.title, text: wikiBooks.description })
    .from(wikiBooks)
    .where(live)
    .orderBy(asc(wikiBooks.sortOrder), asc(wikiBooks.slug));
  const chapters = await tx
    .select({ id: wikiChapters.id, address: sql<string>`${wikiBooks.slug} || '/' || ${wikiChapters.slug}`, title: wikiChapters.title, text: wikiChapters.description })
    .from(wikiChapters)
    .innerJoin(wikiBooks, eq(wikiChapters.bookId, wikiBooks.id))
    .where(and(live, isNull(wikiChapters.deletedAt)))
    .orderBy(asc(wikiBooks.sortOrder), asc(wikiBooks.slug), asc(wikiChapters.sortOrder), asc(wikiChapters.slug));
  // Locked against an edit until the import is done: what an edit hides
  // (drizzle/0115) must not come back with a text checked against the old page.
  const pages = await tx
    .select({ id: wikiPages.id, address: sql<string>`${wikiBooks.slug} || '/' || ${wikiPages.slug}`, title: wikiPages.title, text: wikiPages.content })
    .from(wikiPages)
    .innerJoin(wikiBooks, eq(wikiPages.bookId, wikiBooks.id))
    .where(and(live, isNull(wikiPages.deletedAt)))
    .orderBy(asc(wikiBooks.sortOrder), asc(wikiBooks.slug), asc(wikiPages.slug))
    .for("share", { of: wikiPages });
  const of = (kind: WikiTranslationKind, rows: Omit<EnglishText, "kind">[]): EnglishText[] => rows.map((r) => ({ kind, ...r }));
  return [...of("book", books), ...of("chapter", chapters), ...of("page", pages)];
}

/** Every live thing by the keys a file may use: its address, and with its kind in front ("chapter:<address>"). */
function byFileKey(english: readonly EnglishText[]): Map<string, EnglishText[]> {
  const keys = Map.groupBy(english, (t) => t.address);
  for (const t of english) keys.set(`${t.kind}:${t.address}`, [t]);
  return keys;
}

/** Which of the things at an address the entry is for: a chapter and a page of a book may share one. */
function targetOf(found: readonly EnglishText[], entry: WikiEntry): EnglishText | string {
  if (found.length === 0) return "there is no live book, chapter or page at this address";
  const fits = found.filter((t) => (t.kind === "page" ? entry.description === undefined : entry.content === undefined));
  if (fits.length === 1) return fits[0];
  if (fits.length > 1) return `both a chapter and a page have this address: write chapter:${found[0].address} or page:${found[0].address}`;
  return found.some((t) => t.kind === "page") ? "a page takes title and content" : `a ${found[0].kind} takes title and description`;
}

/** Why an entry cannot be the version of the English text, or null. */
function problemWith(english: EnglishText, entry: WikiEntry): string | null {
  if (entry.source !== wikiSourceHash(english.title, english.text)) return "the English has changed since it was translated";
  if (english.kind === "page") {
    // A version is whole, so a page without its text would show an empty one.
    if (entry.content === undefined && english.text) return "has no content";
    const difference = htmlDifference(english.text ?? "", entry.content ?? "");
    return difference && `the HTML is not the English page's: ${difference}`;
  }
  if (english.text?.trim() && entry.description === undefined) return "has no description, and the English has one";
  if (!english.text?.trim() && entry.description !== undefined) return "has a description, and the English has none";
  return null;
}

export interface WikiImport {
  added: number;
  changed: number;
  unchanged: number;
  /** Every live address, and those without a version in the language after the import. */
  total: number;
  missing: string[];
  /** Addresses whose English has changed since their version was made. */
  outdated: string[];
}

/**
 * Writes the entries as the wiki's versions in `locale`: all of them, or none
 * when one has a problem. An entry that is stored already changes nothing, so
 * the same file can be imported again. Says what the language still lacks.
 */
export async function importWikiTranslations(tx: Tx, locale: Locale, entries: Record<string, WikiEntry>): Promise<WikiImport | { problems: string[] }> {
  const english = await liveTexts(tx);
  const byKey = byFileKey(english);
  const taken = new Set<EnglishText>();
  const problems: string[] = [];
  const rows: (typeof wikiTranslations.$inferInsert)[] = [];
  for (const [key, entry] of Object.entries(entries)) {
    const target = targetOf(byKey.get(key) ?? [], entry);
    const problem = typeof target === "string" ? target : taken.has(target) ? "is in the file twice" : problemWith(target, entry);
    if (typeof target === "string" || problem) {
      problems.push(`${key}: ${problem}`);
      continue;
    }
    taken.add(target);
    const own = { kind: target.kind, locale, title: entry.title, sourceHash: wikiSourceHash(target.title, target.text) };
    rows.push(
      target.kind === "page"
        ? { ...own, pageId: target.id, content: entry.content ?? "", summary: deriveWikiSummary(entry.content) }
        : { ...own, [target.kind === "book" ? "bookId" : "chapterId"]: target.id, description: entry.description ?? null },
    );
  }
  if (problems.length > 0) return { problems };

  const keyOf = (r: { kind: string; bookId?: number | null; chapterId?: number | null; pageId?: number | null }): string => `${r.kind}:${r.bookId ?? r.chapterId ?? r.pageId}`;
  const versions = await tx.select().from(wikiTranslations).where(eq(wikiTranslations.locale, locale));
  const stored = new Map(versions.map((v) => [keyOf(v), v]));
  const hashes = new Map(versions.map((v) => [keyOf(v), v.sourceHash]));
  const done = { added: 0, changed: 0, unchanged: 0 };
  for (const row of rows) {
    const old = stored.get(keyOf(row));
    hashes.set(keyOf(row), row.sourceHash);
    if (!old) {
      await tx.insert(wikiTranslations).values(row);
      done.added++;
    } else if (old.title === row.title && old.description === (row.description ?? null) && old.content === (row.content ?? null) && old.summary === (row.summary ?? null) && old.sourceHash === row.sourceHash) {
      done.unchanged++;
    } else {
      await tx.update(wikiTranslations).set({ ...row, updatedAt: new Date() }).where(eq(wikiTranslations.id, old.id));
      done.changed++;
    }
  }
  const hashOf = (t: EnglishText): string | undefined => hashes.get(`${t.kind}:${t.id}`);
  /** As the file names it. */
  const nameOf = (t: EnglishText): string => ((byKey.get(t.address)?.length ?? 0) > 1 ? `${t.kind}:${t.address}` : t.address);
  return {
    ...done,
    total: english.length,
    missing: english.filter((t) => hashOf(t) === undefined).map(nameOf),
    outdated: english.filter((t) => hashOf(t) !== undefined && hashOf(t) !== wikiSourceHash(t.title, t.text)).map(nameOf),
  };
}
