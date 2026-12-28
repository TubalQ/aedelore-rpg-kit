import { eq, and, isNull, isNotNull, sql, asc, desc, inArray, type SQL } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { removeUploadsLeftBy } from "@/lib/uploads/cleanup";
import { CodedHttpError, HttpError } from "@/lib/api/http-error";
import { wikiBooks, wikiChapters, wikiPageAliases, wikiPages, wikiTranslations } from "@/lib/db/schema";
import { LOCALE_INFO } from "@/lib/i18n/locales";
import type { Locale } from "@/lib/schemas/preferences";
import type { GameTableSearchText } from "@/lib/wiki/fill-game-tables";
import type { WikiTranslations } from "@/lib/wiki/localize";
import { deriveWikiSummary } from "@/lib/wiki/summary.mjs";
import { WIKI_LOCALIZED, type CreateBook, type UpdateBook, type CreateChapter, type UpdateChapter, type CreatePage, type UpdatePage, type WikiTranslationKind } from "@/lib/schemas/wiki";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const TRANSLATION_OF = {
  book: { key: wikiTranslations.bookId, id: wikiBooks.id },
  chapter: { key: wikiTranslations.chapterId, id: wikiChapters.id },
  page: { key: wikiTranslations.pageId, id: wikiPages.id },
} as const;

/**
 * A row's versions in the languages after Swedish (wiki_translations) as one
 * column, `{ es: { title, ... } }`: read inside the row's own query, so a
 * list costs no query more however many languages there are. `fields` is what
 * the list shows. With `only`, the versions in that language alone (a whole
 * book's texts), and their time, which the stripped-content cache needs.
 */
function translationsOf<K extends WikiTranslationKind>(kind: K, fields: readonly (typeof WIKI_LOCALIZED)[K][number][], only?: Locale): SQL<WikiTranslations> {
  const { key, id } = TRANSLATION_OF[kind];
  const pairs = fields.map((f) => sql`${sql.raw(`'${f}'`)}, t.${sql.identifier(f)}`);
  if (only) pairs.push(sql`'updatedAt', floor(extract(epoch from t.updated_at) * 1000)`);
  // Both columns are named with their tables: drizzle drops the table's name
  // in a select without a join, and "id" alone would be the translation's own.
  return sql<WikiTranslations>`(select coalesce(jsonb_object_agg(t.locale, jsonb_build_object(${sql.join(pairs, sql`, `)})), '{}'::jsonb)
    from ${wikiTranslations} t
    where t.${sql.identifier(key.name)} = ${id.table}.${sql.identifier(id.name)}${only ? sql` and t.locale = ${only}` : sql``})`;
}

// A book as the public API gives it (/api/wiki, /api/wiki/books/[slug]). The
// MCP reads those, so a new column joins them only on purpose. The rows carry
// every language; the public routes and the reader localize them
// (lib/wiki/localize.ts), so no *Sv key and no `translations` ever leaves them.
const BOOK_COLUMNS = {
  id: wikiBooks.id,
  slug: wikiBooks.slug,
  title: wikiBooks.title,
  description: wikiBooks.description,
  titleSv: wikiBooks.titleSv,
  descriptionSv: wikiBooks.descriptionSv,
  translations: translationsOf("book", WIKI_LOCALIZED.book),
  coverImage: wikiBooks.coverImage,
  sortOrder: wikiBooks.sortOrder,
};

export async function getBooks() {
  return db
    .select(BOOK_COLUMNS)
    .from(wikiBooks)
    .where(isNull(wikiBooks.deletedAt))
    .orderBy(asc(wikiBooks.sortOrder), asc(wikiBooks.title));
}

/** The live wiki book that lists the ready campaigns (the first in the wiki's order), or null without one. */
export async function getReadyCampaignsBookSlug(): Promise<string | null> {
  const rows = await db
    .select({ slug: wikiBooks.slug })
    .from(wikiBooks)
    .where(and(eq(wikiBooks.listsReadyCampaigns, true), isNull(wikiBooks.deletedAt)))
    .orderBy(asc(wikiBooks.sortOrder), asc(wikiBooks.title))
    .limit(1);
  return rows[0]?.slug ?? null;
}

export async function getBookBySlug(slug: string) {
  const rows = await db
    .select(BOOK_COLUMNS)
    .from(wikiBooks)
    .where(and(eq(wikiBooks.slug, slug), isNull(wikiBooks.deletedAt)))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * A live book for the wiki's own pages: as getBookBySlug, whether it is
 * written for the game master (gmOnly), which puts the spoiler notice first,
 * and whether it lists the published ready campaigns (listsReadyCampaigns).
 */
export async function getReaderBookBySlug(slug: string) {
  const rows = await db
    .select({ ...BOOK_COLUMNS, gmOnly: wikiBooks.gmOnly, listsReadyCampaigns: wikiBooks.listsReadyCampaigns })
    .from(wikiBooks)
    .where(and(eq(wikiBooks.slug, slug), isNull(wikiBooks.deletedAt)))
    .limit(1);
  return rows[0] ?? null;
}

/** Every live page of a live book, for the sitemap. */
export async function getSitemapPages(): Promise<{ bookSlug: string; slug: string; updatedAt: Date; titleSv: string | null; translations: WikiTranslations }[]> {
  return db
    .select({ bookSlug: wikiBooks.slug, slug: wikiPages.slug, updatedAt: wikiPages.updatedAt, titleSv: wikiPages.titleSv, translations: translationsOf("page", ["title"]) })
    .from(wikiPages)
    .innerJoin(wikiBooks, eq(wikiPages.bookId, wikiBooks.id))
    .where(and(isNull(wikiPages.deletedAt), isNull(wikiBooks.deletedAt)))
    .orderBy(asc(wikiBooks.sortOrder), asc(wikiBooks.slug), asc(wikiPages.slug));
}

export async function getChaptersByBook(bookId: number) {
  return db
    .select({
      id: wikiChapters.id,
      bookId: wikiChapters.bookId,
      slug: wikiChapters.slug,
      title: wikiChapters.title,
      description: wikiChapters.description,
      titleSv: wikiChapters.titleSv,
      descriptionSv: wikiChapters.descriptionSv,
      translations: translationsOf("chapter", WIKI_LOCALIZED.chapter),
      sortOrder: wikiChapters.sortOrder,
    })
    .from(wikiChapters)
    .where(and(eq(wikiChapters.bookId, bookId), isNull(wikiChapters.deletedAt)))
    .orderBy(asc(wikiChapters.sortOrder), asc(wikiChapters.title));
}

export async function getPagesByBook(bookId: number) {
  return db
    .select({
      id: wikiPages.id,
      bookId: wikiPages.bookId,
      chapterId: wikiPages.chapterId,
      slug: wikiPages.slug,
      title: wikiPages.title,
      summary: wikiPages.summary,
      titleSv: wikiPages.titleSv,
      summarySv: wikiPages.summarySv,
      translations: translationsOf("page", ["title", "summary"]),
      tags: wikiPages.tags,
      sortOrder: wikiPages.sortOrder,
    })
    .from(wikiPages)
    .where(and(eq(wikiPages.bookId, bookId), isNull(wikiPages.deletedAt)))
    .orderBy(asc(wikiPages.sortOrder), asc(wikiPages.title));
}

/**
 * The slugs of a book's pages (not deleted), or null when there is no such
 * book. The creatures editor checks each creature's page against it.
 */
export async function getBookPageSlugs(bookSlug: string): Promise<string[] | null> {
  const book = await getBookBySlug(bookSlug);
  if (!book) return null;
  return (await getPagesByBook(book.id)).map((p) => p.slug);
}

// Sidor i en bok MED brödtext - för MCP:ns get_rules / full bok-hämtning. De publika
// sök-/list-endpointsen lämnar aldrig ut `content`; detta gör det för en hel bok på en gång.
export async function getPagesByBookWithContent(bookId: number, locale: Locale) {
  return db
    .select({
      id: wikiPages.id,
      bookId: wikiPages.bookId,
      chapterId: wikiPages.chapterId,
      slug: wikiPages.slug,
      title: wikiPages.title,
      content: wikiPages.content,
      summary: wikiPages.summary,
      titleSv: wikiPages.titleSv,
      summarySv: wikiPages.summarySv,
      contentSv: wikiPages.contentSv,
      // Only the language asked for: a whole book in every one is megabytes.
      translations: translationsOf("page", WIKI_LOCALIZED.page, locale),
      tags: wikiPages.tags,
      sortOrder: wikiPages.sortOrder,
      // The version key of the stripped-content cache (public-view.ts).
      updatedAt: wikiPages.updatedAt,
    })
    .from(wikiPages)
    .where(and(eq(wikiPages.bookId, bookId), isNull(wikiPages.deletedAt)))
    .orderBy(asc(wikiPages.sortOrder), asc(wikiPages.title));
}

export async function getPageBySlug(bookSlug: string, pageSlug: string) {
  const rows = await db
    .select({
      id: wikiPages.id,
      bookId: wikiPages.bookId,
      chapterId: wikiPages.chapterId,
      slug: wikiPages.slug,
      title: wikiPages.title,
      content: wikiPages.content,
      summary: wikiPages.summary,
      titleSv: wikiPages.titleSv,
      summarySv: wikiPages.summarySv,
      contentSv: wikiPages.contentSv,
      translations: translationsOf("page", WIKI_LOCALIZED.page),
      authorNote: wikiPages.authorNote,
      tags: wikiPages.tags,
      sortOrder: wikiPages.sortOrder,
      viewCount: wikiPages.viewCount,
    })
    .from(wikiPages)
    .innerJoin(wikiBooks, eq(wikiPages.bookId, wikiBooks.id))
    .where(
      and(
        eq(wikiBooks.slug, bookSlug),
        eq(wikiPages.slug, pageSlug),
        isNull(wikiPages.deletedAt),
        isNull(wikiBooks.deletedAt),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

/**
 * The page an old address stands for: its current slug, when the book has an
 * alias with `pageSlug` (wiki_page_aliases) and both the book and the page are
 * live; null otherwise. Callers look the live page up first (getPageBySlug):
 * a live page with the slug always wins over an alias.
 */
export async function resolvePageAlias(bookSlug: string, pageSlug: string): Promise<string | null> {
  const rows = await db
    .select({ slug: wikiPages.slug })
    .from(wikiPageAliases)
    .innerJoin(wikiBooks, eq(wikiPageAliases.bookId, wikiBooks.id))
    .innerJoin(wikiPages, eq(wikiPageAliases.pageId, wikiPages.id))
    .where(
      and(
        eq(wikiBooks.slug, bookSlug),
        eq(wikiPageAliases.slug, pageSlug),
        isNull(wikiBooks.deletedAt),
        isNull(wikiPages.deletedAt),
      ),
    )
    .limit(1);
  return rows[0]?.slug ?? null;
}

export async function incrementPageViewCount(bookSlug: string, pageSlug: string) {
  await db
    .update(wikiPages)
    .set({ viewCount: sql`${wikiPages.viewCount} + 1` })
    .where(
      and(
        eq(wikiPages.slug, pageSlug),
        isNull(wikiPages.deletedAt),
        eq(
          wikiPages.bookId,
          db
            .select({ id: wikiBooks.id })
            .from(wikiBooks)
            .where(and(eq(wikiBooks.slug, bookSlug), isNull(wikiBooks.deletedAt)))
            .limit(1),
        ),
      ),
    );
}

type SearchOptions = {
  q: string;
  bookId?: number;
  tag?: string;
  limit: number;
  offset: number;
  /** The reader's language, searched besides English and Swedish; the rows carry every language. */
  lang: Locale;
};

/**
 * The wiki search as the public API gives it (/api/wiki/search, which the MCP
 * reads). gameTables are the tables pages can show (gameTableSearchTexts): a
 * page is found by the words in its tables' rows too. The search covers English
 * and Swedish whatever the reader's language, and the reader's own (each with
 * its language's stemmer); the rows carry every language, and the route
 * localizes them.
 */
export async function searchPages(opts: SearchOptions, gameTables: readonly GameTableSearchText[] = []) {
  return (await searchPageRows(opts, gameTables)).map(({ gmOnly: _gmOnly, ...row }) => row);
}

/**
 * The wiki search for the search page: a page of a book written for the game
 * master is found as before, but comes with its title only (no summary and no
 * tags) and marked with gmOnly, so no text of the book shows in the results.
 */
export async function searchPagesForReaders(opts: SearchOptions, gameTables: readonly GameTableSearchText[] = []) {
  return (await searchPageRows(opts, gameTables)).map((row) =>
    row.gmOnly ? { ...row, summary: null, summarySv: null, translations: titlesOnly(row.translations), tags: null } : row,
  );
}

/** The versions with their titles alone. */
function titlesOnly(translations: WikiTranslations): WikiTranslations {
  return Object.fromEntries(Object.entries(translations).map(([locale, { title }]) => [locale, { title }]));
}

async function searchPageRows(opts: SearchOptions, gameTables: readonly GameTableSearchText[]) {
  // Pages in a trashed book or chapter are not found either (search and MCP).
  const conditions = [
    isNull(wikiPages.deletedAt),
    sql`exists (select 1 from ${wikiBooks} b where b.id = ${wikiPages.bookId} and b.deleted_at is null)`,
    sql`(${wikiPages.chapterId} is null or exists (select 1 from ${wikiChapters} c where c.id = ${wikiPages.chapterId} and c.deleted_at is null))`,
  ];

  if (opts.bookId) {
    conditions.push(eq(wikiPages.bookId, opts.bookId));
  }
  if (opts.tag) {
    conditions.push(sql`${opts.tag} = ANY(${wikiPages.tags})`);
  }

  // Only require a full-text match when there is an actual query. Tag-only
  // (or book-only) browsing must list pages without needing the term in content.
  const hasQuery = opts.q.trim().length > 0;
  const enQ = sql`websearch_to_tsquery('english', ${opts.q})`;
  const svQ = sql`websearch_to_tsquery('swedish', ${opts.q})`;
  // The page's version in the reader's language (wiki_translations: none for
  // English and Swedish). Its vector leaves the spoiler blocks out, as the
  // page's own do.
  const ownQ = sql`websearch_to_tsquery(${LOCALE_INFO[opts.lang].searchConfig}::regconfig, ${opts.q})`;
  const ownMatch = sql`${wikiPages.id} in (select t.page_id from ${wikiTranslations} t where t.locale = ${opts.lang} and t.search_vector @@ ${ownQ})`;
  const ownRank = sql`coalesce((select ts_rank(t.search_vector, ${ownQ}) from ${wikiTranslations} t where t.page_id = ${wikiPages.id} and t.locale = ${opts.lang}), 0)`;
  // A page is also found by another address (wiki_page_aliases: an old slug
  // or its Swedish name as ASCII), read as words ("galeb-duhr" as "galeb
  // duhr"), so a search on a name a page had before, or on a Swedish name typed
  // without å, ä and ö, still finds it. A match there ranks like a title.
  const aliasWords = sql`to_tsvector('english', replace(a.slug, '-', ' '))`;
  const aliasMatch = sql`exists (select 1 from ${wikiPageAliases} a where a.page_id = ${wikiPages.id} and ${aliasWords} @@ ${enQ})`;
  const aliasRank = sql`coalesce((select max(ts_rank(setweight(${aliasWords}, 'A'), ${enQ})) from ${wikiPageAliases} a where a.page_id = ${wikiPages.id}), 0)`;
  // A table from the game data is only a placeholder in the stored page, so
  // the tables whose rows match are found first, and then the pages that hold
  // one of them in English or Swedish, ranked by the table's match. (A
  // translation has the English page's own tables: the import checks it.)
  const tableHits = hasQuery && gameTables.length > 0 ? await matchingGameTables(gameTables, enQ, svQ, { query: ownQ, config: LOCALE_INFO[opts.lang].searchConfig }) : [];
  const holds = (pattern: string): SQL => sql`(${wikiPages.content} ~ ${pattern} or ${wikiPages.contentSv} ~ ${pattern})`;
  const tableMatch = tableHits.length
    ? sql.join(tableHits.map((t) => holds(t.pattern)), sql` or `)
    : sql`false`;
  const tableRank = tableHits.length
    ? sql.join(tableHits.map((t) => sql`(case when ${holds(t.pattern)} then ${t.rank}::float8 else 0 end)`), sql` + `)
    : sql`0`;
  if (hasQuery) {
    conditions.push(sql`(search_vector @@ ${enQ} or search_vector_sv @@ ${svQ} or ${ownMatch} or ${aliasMatch} or ${tableMatch})`);
  }

  const rows = await db
    .select({
      id: wikiPages.id,
      bookId: wikiPages.bookId,
      chapterId: wikiPages.chapterId,
      slug: wikiPages.slug,
      title: wikiPages.title,
      summary: wikiPages.summary,
      titleSv: wikiPages.titleSv,
      summarySv: wikiPages.summarySv,
      translations: translationsOf("page", ["title", "summary"]),
      tags: wikiPages.tags,
      sortOrder: wikiPages.sortOrder,
      gmOnly: sql<boolean>`coalesce((select b.gm_only from ${wikiBooks} b where b.id = ${wikiPages.bookId}), false)`,
      rank: hasQuery
        ? sql<number>`greatest(ts_rank(search_vector, ${enQ}), ts_rank(search_vector_sv, ${svQ}), ${ownRank}) + ${aliasRank} + ${tableRank}`.as("rank")
        : sql<number>`0`.as("rank"),
    })
    .from(wikiPages)
    .where(and(...conditions))
    // A stable order: equal ranks by title, then id, so paging is steady.
    // The English title is the tie-break in either language: it never changes
    // with the reader.
    .orderBy(hasQuery ? sql`rank DESC, ${wikiPages.title} ASC, ${wikiPages.id} ASC` : sql`${wikiPages.sortOrder} ASC, ${wikiPages.title} ASC, ${wikiPages.id} ASC`)
    .limit(opts.limit)
    .offset(opts.offset);

  return rows;
}

/**
 * The game tables whose rows match a search, with how well: the English words
 * with the English stemmer, the Swedish ones (textSv) with the Swedish one, and
 * those in the reader's language (textOwn) with its own.
 */
async function matchingGameTables(tables: readonly GameTableSearchText[], enQ: SQL, svQ: SQL, reader: { query: SQL; config: string }): Promise<{ pattern: string; rank: number }[]> {
  const en = sql`to_tsvector('english', t.text)`;
  const sv = sql`to_tsvector('swedish', coalesce(t."textSv", ''))`;
  const own = sql`to_tsvector(${reader.config}::regconfig, coalesce(t."textOwn", ''))`;
  const rows = await db.execute(sql`
    select t.pattern, greatest(ts_rank(${en}, ${enQ}), ts_rank(${sv}, ${svQ}), ts_rank(${own}, ${reader.query}))::float8 as rank
    from jsonb_to_recordset(${JSON.stringify(tables)}::jsonb) as t(pattern text, text text, "textSv" text, "textOwn" text)
    where ${en} @@ ${enQ} or ${sv} @@ ${svQ} or ${own} @@ ${reader.query}`);
  return Array.from(rows, (r) => ({ pattern: String(r.pattern), rank: Number(r.rank) }));
}

export async function getRecentPages(limit = 8) {
  return db
    .select({
      id: wikiPages.id,
      slug: wikiPages.slug,
      title: wikiPages.title,
      summary: wikiPages.summary,
      titleSv: wikiPages.titleSv,
      summarySv: wikiPages.summarySv,
      translations: translationsOf("page", ["title", "summary"]),
      updatedAt: wikiPages.updatedAt,
      viewCount: wikiPages.viewCount,
      book: { slug: wikiBooks.slug, title: wikiBooks.title, titleSv: wikiBooks.titleSv, translations: translationsOf("book", ["title"]) },
    })
    .from(wikiPages)
    .innerJoin(wikiBooks, eq(wikiPages.bookId, wikiBooks.id))
    .where(and(isNull(wikiPages.deletedAt), isNull(wikiBooks.deletedAt)))
    .orderBy(desc(wikiPages.updatedAt))
    .limit(limit);
}

export async function getAllTags(): Promise<string[]> {
  const rows = await db
    .select({
      tag: sql<string>`DISTINCT unnest(${wikiPages.tags})`.as("tag"),
    })
    .from(wikiPages)
    .where(and(isNull(wikiPages.deletedAt), sql`${wikiPages.tags} IS NOT NULL`))
    .orderBy(sql`tag`);
  return rows.map((r) => r.tag);
}

// --- Admin CRUD: Books ---

export async function getBookById(id: number) {
  const rows = await db
    .select({
      id: wikiBooks.id,
      slug: wikiBooks.slug,
      title: wikiBooks.title,
      description: wikiBooks.description,
      titleSv: wikiBooks.titleSv,
      descriptionSv: wikiBooks.descriptionSv,
      coverImage: wikiBooks.coverImage,
      authorNote: wikiBooks.authorNote,
      gmOnly: wikiBooks.gmOnly,
      listsReadyCampaigns: wikiBooks.listsReadyCampaigns,
      sortOrder: wikiBooks.sortOrder,
    })
    .from(wikiBooks)
    .where(and(eq(wikiBooks.id, id), isNull(wikiBooks.deletedAt)))
    .limit(1);
  return rows[0] ?? null;
}

export async function createBook(data: CreateBook) {
  const rows = await db
    .insert(wikiBooks)
    .values(data)
    .returning({
      id: wikiBooks.id,
      slug: wikiBooks.slug,
      title: wikiBooks.title,
      description: wikiBooks.description,
      titleSv: wikiBooks.titleSv,
      descriptionSv: wikiBooks.descriptionSv,
      coverImage: wikiBooks.coverImage,
      authorNote: wikiBooks.authorNote,
      gmOnly: wikiBooks.gmOnly,
      listsReadyCampaigns: wikiBooks.listsReadyCampaigns,
      sortOrder: wikiBooks.sortOrder,
    });
  return rows[0];
}

export async function updateBook(id: number, data: UpdateBook) {
  const rows = await db
    .update(wikiBooks)
    .set({ ...data, updatedAt: new Date() })
    .where(and(eq(wikiBooks.id, id), isNull(wikiBooks.deletedAt)))
    .returning({
      id: wikiBooks.id,
      slug: wikiBooks.slug,
      title: wikiBooks.title,
      description: wikiBooks.description,
      titleSv: wikiBooks.titleSv,
      descriptionSv: wikiBooks.descriptionSv,
      coverImage: wikiBooks.coverImage,
      authorNote: wikiBooks.authorNote,
      gmOnly: wikiBooks.gmOnly,
      listsReadyCampaigns: wikiBooks.listsReadyCampaigns,
      sortOrder: wikiBooks.sortOrder,
    });
  return rows[0] ?? null;
}

export async function softDeleteBook(id: number) {
  const now = new Date();
  // Atomic: the book and its cascade-hidden chapters/pages move together.
  await db.transaction(async (tx) => {
    const rows = await tx
      .update(wikiBooks)
      .set({ deletedAt: now })
      .where(and(eq(wikiBooks.id, id), isNull(wikiBooks.deletedAt)))
      .returning({ id: wikiBooks.id });
    if (rows[0]) {
      // Cascade: hide chapters and pages that were still live (same timestamp).
      await tx
        .update(wikiChapters)
        .set({ deletedAt: now })
        .where(and(eq(wikiChapters.bookId, id), isNull(wikiChapters.deletedAt)));
      await tx
        .update(wikiPages)
        .set({ deletedAt: now })
        .where(and(eq(wikiPages.bookId, id), isNull(wikiPages.deletedAt)));
    }
  });
}

export async function restoreBook(id: number): Promise<boolean> {
  // Atomic: read the cascade timestamp and restore book + children together.
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ deletedAt: wikiBooks.deletedAt })
      .from(wikiBooks)
      .where(and(eq(wikiBooks.id, id), isNotNull(wikiBooks.deletedAt)));
    if (!existing?.deletedAt) return false;
    const ts = existing.deletedAt;
    await tx
      .update(wikiBooks)
      .set({ deletedAt: sql`NULL` })
      .where(eq(wikiBooks.id, id));
    // Restore only children cascade-deleted together with the book.
    await tx
      .update(wikiChapters)
      .set({ deletedAt: sql`NULL` })
      .where(and(eq(wikiChapters.bookId, id), eq(wikiChapters.deletedAt, ts)));
    await tx
      .update(wikiPages)
      .set({ deletedAt: sql`NULL` })
      .where(and(eq(wikiPages.bookId, id), eq(wikiPages.deletedAt, ts)));
    return true;
  });
}

/**
 * Deletes a book in the trash for good, its chapters and pages with it (the
 * foreign keys cascade), and then the uploaded images none of the remaining
 * rows refers to. The chapters and pages are read first in the
 * deletion's transaction, since the cascade does not return them.
 */
export async function permanentDeleteBook(id: number) {
  const gone = await db.transaction(async (tx) => {
    // Locked, so a restore cannot bring it back between the read and the delete.
    const [book] = await tx
      .select()
      .from(wikiBooks)
      .where(and(eq(wikiBooks.id, id), isNotNull(wikiBooks.deletedAt)))
      .for("update");
    if (!book) return [];
    const chapters = await tx.select().from(wikiChapters).where(eq(wikiChapters.bookId, id));
    const pages = await tx
      .select({
        content: wikiPages.content,
        summary: wikiPages.summary,
        contentSv: wikiPages.contentSv,
        summarySv: wikiPages.summarySv,
        authorNote: wikiPages.authorNote,
      })
      .from(wikiPages)
      .where(eq(wikiPages.bookId, id));
    const translations = await translationTexts(tx, sql`${wikiPages.bookId} = ${id}`);
    await tx.delete(wikiBooks).where(eq(wikiBooks.id, id));
    return [book, ...chapters, ...pages, ...translations];
  });
  await removeUploadsLeftBy(gone);
}

/** The translated texts of the pages that match, for the images they name: the cascade does not return them. */
async function translationTexts(tx: Tx, pages: SQL) {
  return tx
    .select({ content: wikiTranslations.content })
    .from(wikiTranslations)
    .innerJoin(wikiPages, eq(wikiTranslations.pageId, wikiPages.id))
    .where(pages);
}

export async function getDeletedBooks() {
  return db
    .select({
      id: wikiBooks.id,
      slug: wikiBooks.slug,
      title: wikiBooks.title,
      description: wikiBooks.description,
      coverImage: wikiBooks.coverImage,
      sortOrder: wikiBooks.sortOrder,
      deletedAt: wikiBooks.deletedAt,
    })
    .from(wikiBooks)
    .where(isNotNull(wikiBooks.deletedAt))
    .orderBy(desc(wikiBooks.deletedAt));
}

// --- Admin CRUD: Chapters ---

export async function getChapterById(id: number) {
  const rows = await db
    .select({
      id: wikiChapters.id,
      bookId: wikiChapters.bookId,
      slug: wikiChapters.slug,
      title: wikiChapters.title,
      description: wikiChapters.description,
      titleSv: wikiChapters.titleSv,
      descriptionSv: wikiChapters.descriptionSv,
      authorNote: wikiChapters.authorNote,
      sortOrder: wikiChapters.sortOrder,
    })
    .from(wikiChapters)
    .where(and(eq(wikiChapters.id, id), isNull(wikiChapters.deletedAt)))
    .limit(1);
  return rows[0] ?? null;
}

export async function createChapter(data: CreateChapter) {
  const rows = await db
    .insert(wikiChapters)
    .values(data)
    .returning({
      id: wikiChapters.id,
      bookId: wikiChapters.bookId,
      slug: wikiChapters.slug,
      title: wikiChapters.title,
      description: wikiChapters.description,
      titleSv: wikiChapters.titleSv,
      descriptionSv: wikiChapters.descriptionSv,
      authorNote: wikiChapters.authorNote,
      sortOrder: wikiChapters.sortOrder,
    });
  return rows[0];
}

export async function updateChapter(id: number, data: UpdateChapter) {
  const rows = await db
    .update(wikiChapters)
    .set({ ...data, updatedAt: new Date() })
    .where(and(eq(wikiChapters.id, id), isNull(wikiChapters.deletedAt)))
    .returning({
      id: wikiChapters.id,
      bookId: wikiChapters.bookId,
      slug: wikiChapters.slug,
      title: wikiChapters.title,
      description: wikiChapters.description,
      titleSv: wikiChapters.titleSv,
      descriptionSv: wikiChapters.descriptionSv,
      authorNote: wikiChapters.authorNote,
      sortOrder: wikiChapters.sortOrder,
    });
  return rows[0] ?? null;
}

export async function softDeleteChapter(id: number) {
  const now = new Date();
  // Atomic: the chapter and its cascade-hidden pages move together.
  await db.transaction(async (tx) => {
    const rows = await tx
      .update(wikiChapters)
      .set({ deletedAt: now })
      .where(and(eq(wikiChapters.id, id), isNull(wikiChapters.deletedAt)))
      .returning({ id: wikiChapters.id });
    if (rows[0]) {
      await tx
        .update(wikiPages)
        .set({ deletedAt: now })
        .where(and(eq(wikiPages.chapterId, id), isNull(wikiPages.deletedAt)));
    }
  });
}

export async function restoreChapter(id: number): Promise<boolean> {
  // Atomic: validate + restore chapter and its pages together.
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ deletedAt: wikiChapters.deletedAt, bookId: wikiChapters.bookId })
      .from(wikiChapters)
      .where(and(eq(wikiChapters.id, id), isNotNull(wikiChapters.deletedAt)));
    if (!existing?.deletedAt) return false;
    // Don't restore into a deleted book - that would orphan the chapter.
    const [book] = await tx
      .select({ deletedAt: wikiBooks.deletedAt })
      .from(wikiBooks)
      .where(eq(wikiBooks.id, existing.bookId));
    if (book?.deletedAt) return false;
    const ts = existing.deletedAt;
    await tx
      .update(wikiChapters)
      .set({ deletedAt: sql`NULL` })
      .where(eq(wikiChapters.id, id));
    await tx
      .update(wikiPages)
      .set({ deletedAt: sql`NULL` })
      .where(and(eq(wikiPages.chapterId, id), eq(wikiPages.deletedAt, ts)));
    return true;
  });
}

/**
 * Deletes a chapter in the trash for good. Its pages stay in the trash
 * without a chapter (the foreign key sets null), so only images in the
 * chapter's own fields can be left unreferenced.
 */
export async function permanentDeleteChapter(id: number) {
  const rows = await db
    .delete(wikiChapters)
    .where(and(eq(wikiChapters.id, id), isNotNull(wikiChapters.deletedAt)))
    .returning();
  await removeUploadsLeftBy(rows);
}

export async function getDeletedChapters() {
  return db
    .select({
      id: wikiChapters.id,
      bookId: wikiChapters.bookId,
      slug: wikiChapters.slug,
      title: wikiChapters.title,
      description: wikiChapters.description,
      sortOrder: wikiChapters.sortOrder,
      deletedAt: wikiChapters.deletedAt,
      bookTitle: wikiBooks.title,
    })
    .from(wikiChapters)
    .innerJoin(wikiBooks, eq(wikiChapters.bookId, wikiBooks.id))
    .where(isNotNull(wikiChapters.deletedAt))
    .orderBy(desc(wikiChapters.deletedAt));
}

// --- Admin CRUD: Pages ---

export async function getPageById(id: number) {
  const rows = await db
    .select({
      id: wikiPages.id,
      bookId: wikiPages.bookId,
      chapterId: wikiPages.chapterId,
      slug: wikiPages.slug,
      title: wikiPages.title,
      content: wikiPages.content,
      summary: wikiPages.summary,
      titleSv: wikiPages.titleSv,
      summarySv: wikiPages.summarySv,
      contentSv: wikiPages.contentSv,
      translations: translationsOf("page", WIKI_LOCALIZED.page),
      authorNote: wikiPages.authorNote,
      tags: wikiPages.tags,
      sortOrder: wikiPages.sortOrder,
      viewCount: wikiPages.viewCount,
    })
    .from(wikiPages)
    .where(and(eq(wikiPages.id, id), isNull(wikiPages.deletedAt)))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * A page's chapter must be a live chapter of the page's own book. The
 * admin API took any chapter id, so a page could sit under another book's
 * chapter. Throws 400 otherwise.
 */
async function assertChapterInBook(chapterId: number | null | undefined, bookId: number): Promise<void> {
  if (chapterId == null) return;
  const [ch] = await db
    .select({ id: wikiChapters.id })
    .from(wikiChapters)
    .where(and(eq(wikiChapters.id, chapterId), eq(wikiChapters.bookId, bookId), isNull(wikiChapters.deletedAt)));
  if (!ch) throw new HttpError(400, "The chapter does not belong to this book");
}

const PAGE_FIELDS = {
  id: wikiPages.id,
  bookId: wikiPages.bookId,
  chapterId: wikiPages.chapterId,
  slug: wikiPages.slug,
  title: wikiPages.title,
  content: wikiPages.content,
  summary: wikiPages.summary,
  titleSv: wikiPages.titleSv,
  summarySv: wikiPages.summarySv,
  contentSv: wikiPages.contentSv,
  authorNote: wikiPages.authorNote,
  tags: wikiPages.tags,
  sortOrder: wikiPages.sortOrder,
};

/**
 * A page's summaries from the texts an update sets: summary from
 * content and summarySv from contentSv, each only when its text is in the
 * update, so one that leaves a text alone leaves its summary too. Every write
 * of a page's text derives its summary (deriveWikiSummary); a summary is never
 * taken from the caller.
 */
function summariesOf(texts: { content?: string | null; contentSv?: string | null }): { summary?: string | null; summarySv?: string | null } {
  return {
    ...(texts.content !== undefined ? { summary: deriveWikiSummary(texts.content) } : {}),
    ...(texts.contentSv !== undefined ? { summarySv: deriveWikiSummary(texts.contentSv) } : {}),
  };
}

/**
 * Creates a page. An address another live page of the book has is a 409
 * (wikiSlugTaken), also when the unique index stops a page created at the
 * same moment. An alias with the address is dropped in the same transaction,
 * since the new page now holds that address (as when a page moves there).
 */
export async function createPage(data: CreatePage) {
  await assertChapterInBook(data.chapterId, data.bookId);
  return db.transaction(async (tx) => {
    const [taken] = await liveSlugs(tx, data.bookId, [data.slug]);
    if (taken) throw new CodedHttpError(409, "wikiSlugTaken", { slug: data.slug });
    const rows = await tx
      .insert(wikiPages)
      .values({ ...data, summary: deriveWikiSummary(data.content), summarySv: deriveWikiSummary(data.contentSv) })
      .returning(PAGE_FIELDS)
      .catch((err: unknown) => {
        if (isPageSlugConflict(err)) throw new CodedHttpError(409, "wikiSlugTaken", { slug: data.slug });
        throw err;
      });
    await dropAliases(tx, data.bookId, [data.slug]);
    return rows[0];
  });
}

/** The addresses among `slugs` that a live page of the book has. */
async function liveSlugs(tx: Tx | typeof db, bookId: number, slugs: string[]): Promise<string[]> {
  if (slugs.length === 0) return [];
  const rows = await tx
    .select({ slug: wikiPages.slug })
    .from(wikiPages)
    .where(and(eq(wikiPages.bookId, bookId), isNull(wikiPages.deletedAt), inArray(wikiPages.slug, slugs)));
  return rows.map((r) => r.slug);
}

/**
 * A page now holds these addresses in its book, so no alias may keep them.
 * That holds for every kind of alias: a page that takes a slug which was an
 * old address or another page's Swedish name takes it over, and the alias is
 * gone (a live page always wins over an alias anyway).
 */
async function dropAliases(tx: Tx, bookId: number, slugs: string[]): Promise<void> {
  if (slugs.length === 0) return;
  await tx
    .delete(wikiPageAliases)
    .where(and(eq(wikiPageAliases.bookId, bookId), inArray(wikiPageAliases.slug, slugs)));
}

const PAGE_SLUG_INDEX = "idx_wiki_pages_book_slug";

/** Whether a write failed on the rule that a live page's address is unique in its book. */
export function isPageSlugConflict(err: unknown): boolean {
  for (let e: unknown = err, depth = 0; e && depth < 3; depth++) {
    const pg = e as { code?: unknown; constraint_name?: unknown };
    if (pg.code === "23505" && pg.constraint_name === PAGE_SLUG_INDEX) return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * Saves a page's fields. A new slug moves the page to a new address in its
 * book, and the old one becomes an alias that redirects to it
 * (wiki_page_aliases); an alias with the new slug is dropped, since the page
 * now holds that address. A slug another live page of the book has is a 409
 * (wikiSlugTaken). A new text gives a new summary in its language (summariesOf).
 * When the English text hides something else than before (its spoiler blocks),
 * the database removes the page's translations, whoever writes the page
 * (trigger wiki_drop_outspoken_translations, drizzle/0115): they may show what
 * it now hides. The reader gets the English text until the page is translated
 * and imported again.
 */
export async function updatePage(id: number, data: UpdatePage) {
  if (data.chapterId != null) {
    const [page] = await db.select({ bookId: wikiPages.bookId }).from(wikiPages).where(eq(wikiPages.id, id));
    if (page) await assertChapterInBook(data.chapterId, page.bookId);
  }
  const { slug, ...fields } = data;
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({ bookId: wikiPages.bookId, slug: wikiPages.slug })
      .from(wikiPages)
      .where(and(eq(wikiPages.id, id), isNull(wikiPages.deletedAt)))
      .for("update");
    if (!current) return null;
    const moved = slug !== undefined && slug !== current.slug ? slug : null;
    if (moved) {
      const [taken] = await liveSlugs(tx, current.bookId, [moved]);
      if (taken) throw new CodedHttpError(409, "wikiSlugTaken", { slug: moved });
    }
    // The check above takes no lock, so a page created or moved to the same
    // address at the same moment is stopped by the unique index instead; that
    // gives the same coded error, so the editor can say it in the player's language.
    const rows = await tx
      .update(wikiPages)
      .set({ ...fields, ...summariesOf(fields), ...(moved ? { slug: moved } : {}), updatedAt: new Date() })
      .where(eq(wikiPages.id, id))
      .returning(PAGE_FIELDS)
      .catch((err: unknown) => {
        if (moved && isPageSlugConflict(err)) throw new CodedHttpError(409, "wikiSlugTaken", { slug: moved });
        throw err;
      });
    if (moved) {
      await tx
        .insert(wikiPageAliases)
        .values({ bookId: current.bookId, slug: current.slug, pageId: id })
        .onConflictDoUpdate({
          target: [wikiPageAliases.bookId, wikiPageAliases.slug],
          set: { pageId: id, createdAt: new Date() },
        });
      await dropAliases(tx, current.bookId, [moved]);
    }
    return rows[0] ?? null;
  });
}

export async function softDeletePage(id: number) {
  await db
    .update(wikiPages)
    .set({ deletedAt: new Date() })
    .where(and(eq(wikiPages.id, id), isNull(wikiPages.deletedAt)));
}

export async function restorePage(id: number): Promise<boolean> {
  const [page] = await db
    .select({ bookId: wikiPages.bookId, chapterId: wikiPages.chapterId })
    .from(wikiPages)
    .where(and(eq(wikiPages.id, id), isNotNull(wikiPages.deletedAt)));
  if (!page) return false;
  // Don't restore into a deleted book/chapter - that would orphan the page.
  const [book] = await db
    .select({ deletedAt: wikiBooks.deletedAt })
    .from(wikiBooks)
    .where(eq(wikiBooks.id, page.bookId));
  if (book?.deletedAt) return false;
  if (page.chapterId != null) {
    const [chapter] = await db
      .select({ deletedAt: wikiChapters.deletedAt })
      .from(wikiChapters)
      .where(eq(wikiChapters.id, page.chapterId));
    if (chapter?.deletedAt) return false;
  }
  await db
    .update(wikiPages)
    .set({ deletedAt: sql`NULL` })
    .where(eq(wikiPages.id, id));
  return true;
}

/** Deletes a page in the trash for good, then the uploaded images no other row refers to. */
export async function permanentDeletePage(id: number) {
  const gone = await db.transaction(async (tx) => {
    const translations = await translationTexts(tx, eq(wikiPages.id, id));
    const rows = await tx
      .delete(wikiPages)
      .where(and(eq(wikiPages.id, id), isNotNull(wikiPages.deletedAt)))
      .returning({
        content: wikiPages.content,
        summary: wikiPages.summary,
        contentSv: wikiPages.contentSv,
        summarySv: wikiPages.summarySv,
        authorNote: wikiPages.authorNote,
      });
    return rows.length > 0 ? [...rows, ...translations] : [];
  });
  await removeUploadsLeftBy(gone);
}

export async function getDeletedPages() {
  return db
    .select({
      id: wikiPages.id,
      bookId: wikiPages.bookId,
      chapterId: wikiPages.chapterId,
      slug: wikiPages.slug,
      title: wikiPages.title,
      summary: wikiPages.summary,
      sortOrder: wikiPages.sortOrder,
      deletedAt: wikiPages.deletedAt,
      bookTitle: wikiBooks.title,
    })
    .from(wikiPages)
    .innerJoin(wikiBooks, eq(wikiPages.bookId, wikiBooks.id))
    .where(isNotNull(wikiPages.deletedAt))
    .orderBy(desc(wikiPages.deletedAt));
}

export async function bulkImportPages(
  bookId: number,
  chapterId: number | null | undefined,
  pages: { title: string; slug: string; content?: string | null; tags?: string[] | null; sortOrder: number }[],
) {
  await assertChapterInBook(chapterId, bookId);
  // Say which addresses stop the import (importSlugConflict).
  const slugs = pages.map((p) => p.slug);
  const twice = [...new Set(slugs.filter((s, i) => slugs.indexOf(s) !== i))];
  const values = pages.map((p) => ({
    bookId,
    chapterId: chapterId ?? null,
    title: p.title,
    slug: p.slug,
    content: p.content ?? null,
    summary: deriveWikiSummary(p.content),
    tags: p.tags ?? null,
    sortOrder: p.sortOrder,
  }));
  const fields = {
    id: wikiPages.id,
    bookId: wikiPages.bookId,
    chapterId: wikiPages.chapterId,
    slug: wikiPages.slug,
    title: wikiPages.title,
    sortOrder: wikiPages.sortOrder,
  };
  try {
    return await db.transaction(async (tx) => {
      const conflict = importSlugConflict(twice, await liveSlugs(tx, bookId, slugs));
      if (conflict) throw conflict;
      const rows = await tx.insert(wikiPages).values(values).returning(fields);
      await dropAliases(tx, bookId, slugs);
      return rows;
    });
  } catch (err) {
    // A page created at the same moment got there first: the unique index
    // stopped the batch, and the addresses it took are live now.
    if (!isPageSlugConflict(err)) throw err;
    const live = await liveSlugs(db, bookId, slugs);
    throw importSlugConflict([], live.length > 0 ? live : slugs) ?? err;
  }
}

/**
 * Why a bulk import may not run, or null. An address the import has twice is
 * wikiImportSlugTwice, since it is not in the book. One address a live page
 * has is wikiSlugTaken, as for a single new page; several are wikiSlugsTaken,
 * which names them all.
 */
export function importSlugConflict(twice: string[], live: string[]): CodedHttpError | null {
  if (twice.length > 0) return new CodedHttpError(409, "wikiImportSlugTwice", { slugs: twice.join(", ") });
  if (live.length === 1) return new CodedHttpError(409, "wikiSlugTaken", { slug: live[0] });
  if (live.length > 1) return new CodedHttpError(409, "wikiSlugsTaken", { slugs: live.join(", ") });
  return null;
}
