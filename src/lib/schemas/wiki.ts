import { z } from "zod";
import { LocaleSchema } from "./preferences";

/**
 * The fields of a book, chapter or page that have a Swedish version: each
 * `<field>Sv` sits next to `<field>` in the same row. The single list the
 * localizer (lib/wiki/localize.ts), the editors (lib/wiki/sv-patch.ts) and
 * the public view (lib/wiki/public-view.ts) read.
 */
export const WIKI_LOCALIZED = {
  book: ["title", "description"],
  chapter: ["title", "description"],
  page: ["title", "summary", "content"],
} as const;
export type SvKey<K extends string> = `${K}Sv`;

/** What can have a row of its own in a further language (wiki_translations). */
export const WIKI_TRANSLATION_KINDS = ["book", "chapter", "page"] as const satisfies readonly (keyof typeof WIKI_LOCALIZED)[];
export type WikiTranslationKind = (typeof WIKI_TRANSLATION_KINDS)[number];

/**
 * The localized fields of a page that its editor writes. The summary is not
 * one: the server derives it from the text in each language whenever the text
 * is saved (lib/wiki/summary.mjs).
 */
export const WIKI_PAGE_EDITED = ["title", "content"] as const satisfies readonly (typeof WIKI_LOCALIZED.page)[number][];

export const WikiBookSchema = z.object({
  id: z.number(),
  slug: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  coverImage: z.string().nullable(),
  sortOrder: z.number(),
});

// The admin view of a book also carries the private author note, and whether
// the book is written for the game master (gmOnly: a spoiler notice before its
// pages, and its titles only in the wiki search).
// It carries the Swedish version as stored, too (null: none), and whether the
// book lists the published ready campaigns above its pages.
export const AdminWikiBookSchema = WikiBookSchema.extend({
  authorNote: z.string().nullable(),
  gmOnly: z.boolean(),
  listsReadyCampaigns: z.boolean(),
  titleSv: z.string().nullable(),
  descriptionSv: z.string().nullable(),
});
export type AdminWikiBook = z.infer<typeof AdminWikiBookSchema>;

export const WikiChapterSchema = z.object({
  id: z.number(),
  bookId: z.number(),
  slug: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  sortOrder: z.number(),
});

export const WikiPageSummarySchema = z.object({
  id: z.number(),
  bookId: z.number(),
  chapterId: z.number().nullable(),
  slug: z.string(),
  title: z.string(),
  summary: z.string().nullable(),
  tags: z.array(z.string()).nullable(),
  sortOrder: z.number(),
});

export const WikiPageSchema = WikiPageSummarySchema.extend({
  content: z.string().nullable(),
  authorNote: z.string().nullable(),
  viewCount: z.number(),
});

// What the admin routes return: both languages as stored. The editors read
// these; the reader and the public API never see a *Sv key (localize.ts).
export const AdminWikiChapterSchema = WikiChapterSchema.extend({
  titleSv: z.string().nullable(),
  descriptionSv: z.string().nullable(),
});
export const AdminWikiPageSummarySchema = WikiPageSummarySchema.extend({
  titleSv: z.string().nullable(),
  summarySv: z.string().nullable(),
});
export const AdminWikiPageSchema = WikiPageSchema.extend({
  titleSv: z.string().nullable(),
  summarySv: z.string().nullable(),
  contentSv: z.string().nullable(),
});
export type AdminWikiChapter = z.infer<typeof AdminWikiChapterSchema>;
export type AdminWikiPageSummary = z.infer<typeof AdminWikiPageSummarySchema>;
export type AdminWikiPage = z.infer<typeof AdminWikiPageSchema>;

// A NUL byte made Postgres fail (22021) and a bookId past int4 overflowed,
// both as a 500. Refused here, so the search answers 400 / no results.
const NUL = String.fromCharCode(0);
const searchText = (max: number) => z.string().max(max).refine((s) => !s.includes(NUL), "Invalid character");
const PG_INT_MAX = 2_147_483_647;

export const WikiSearchParamsSchema = z.object({
  q: searchText(200).pipe(z.string().min(1)),
  bookId: z.coerce.number().int().positive().max(PG_INT_MAX).optional(),
  tag: searchText(100).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  // The language of the text in the results. The search itself always covers
  // English and Swedish, and the language asked for.
  lang: LocaleSchema.default("en"),
});

// `?lang=` on the public wiki routes: English unless another is asked for. The API
// never takes it from the cookie or the account, so the MCP stays English.
export const WikiLangParamSchema = z.object({ lang: LocaleSchema.default("en") });

export type WikiBook = z.infer<typeof WikiBookSchema>;
export type WikiChapter = z.infer<typeof WikiChapterSchema>;
export type WikiPageSummary = z.infer<typeof WikiPageSummarySchema>;
export type WikiPage = z.infer<typeof WikiPageSchema>;
export type WikiSearchParams = z.infer<typeof WikiSearchParamsSchema>;

// --- Admin CRUD schemas ---

/** A page's or chapter's address in its book: lower-case letters, digits and dashes. */
export const WIKI_SLUG_PATTERN = "^[a-z0-9-]+$";
export const WikiSlugSchema = z.string().min(1).max(200).regex(new RegExp(WIKI_SLUG_PATTERN));

// /wiki/search is the search page, so a book there could never be reached.
const RESERVED_BOOK_SLUGS = ["search"];

// The Swedish version's fields. None has a default (Rule 11): an update that
// leaves them out leaves the stored version as it is.
const svTitle = z.string().trim().min(1).max(200).nullable().optional();
const svDescription = z.string().max(2000).nullable().optional();
const svContent = z.string().nullable().optional();

type SvPageBody = { titleSv?: string | null; contentSv?: string | null };
type SvTitledBody = { titleSv?: string | null; descriptionSv?: string | null };

// A page's Swedish version is whole: title and text come and go together, or
// the row's check (wiki_pages_sv_check) would refuse it as a 500. Its summary
// comes from its text (see the page schemas below), so it goes with it.
function svWholePage(p: SvPageBody, ctx: z.RefinementCtx): void {
  if ((p.titleSv === undefined) !== (p.contentSv === undefined) || (p.titleSv === null) !== (p.contentSv === null)) {
    ctx.addIssue({ code: "custom", path: ["titleSv"], message: "titleSv and contentSv are sent together" });
  }
}

// A book's or chapter's Swedish description needs a Swedish title in the same
// body, and removing the title removes the description with it.
function svTitled(p: SvTitledBody, ctx: z.RefinementCtx): void {
  if (p.descriptionSv != null && typeof p.titleSv !== "string") {
    ctx.addIssue({ code: "custom", path: ["descriptionSv"], message: "A Swedish description needs a Swedish title" });
  }
  if (p.titleSv === null && p.descriptionSv !== null) {
    ctx.addIssue({ code: "custom", path: ["descriptionSv"], message: "Removing the Swedish title removes its description too (descriptionSv null)" });
  }
}

const CreateBookFields = z.object({
  title: z.string().min(1).max(200),
  slug: z
    .string()
    .min(1)
    .max(200)
    .regex(/^[a-z0-9-]+$/)
    .refine((s) => !RESERVED_BOOK_SLUGS.includes(s), { message: "This address is reserved for the wiki search" }),
  description: z.string().max(2000).nullable().optional(),
  titleSv: svTitle,
  descriptionSv: svDescription,
  coverImage: z.string().max(500).nullable().optional(),
  authorNote: z.string().max(2000).nullable().optional(),
  gmOnly: z.boolean().optional(),
  listsReadyCampaigns: z.boolean().optional(),
  sortOrder: z.number().int().min(0).default(0),
});
export const CreateBookSchema = CreateBookFields.superRefine(svTitled);

// `.partial()` re-applies the `.default(0)` from sortOrder, so a PATCH that omits
// it would reset the row to 0 (Rule 11). Override to a no-default optional so an
// absent sortOrder stays `undefined` and Drizzle leaves the column untouched.
// Zod cannot omit or extend a refined object, so the refine comes last.
export const UpdateBookSchema = CreateBookFields.partial()
  .omit({ slug: true })
  .extend({ sortOrder: z.number().int().min(0).optional() })
  .superRefine(svTitled);

const CreateChapterFields = z.object({
  bookId: z.number().int().positive(),
  title: z.string().min(1).max(200),
  slug: WikiSlugSchema,
  description: z.string().max(2000).nullable().optional(),
  titleSv: svTitle,
  descriptionSv: svDescription,
  authorNote: z.string().max(2000).nullable().optional(),
  sortOrder: z.number().int().min(0).default(0),
});
export const CreateChapterSchema = CreateChapterFields.superRefine(svTitled);

export const UpdateChapterSchema = CreateChapterFields.partial()
  .omit({ slug: true, bookId: true })
  .extend({ sortOrder: z.number().int().min(0).optional() })
  .superRefine(svTitled);

// A page has no summary field to write: the server derives summary and
// summarySv from content and contentSv whenever they are saved
// (lib/wiki/summary.mjs). A body that still sends them is not refused;
// the keys are dropped, as Zod drops every key a schema does not name.
const CreatePageFields = z.object({
  bookId: z.number().int().positive(),
  chapterId: z.number().int().positive().nullable().optional(),
  title: z.string().min(1).max(200),
  slug: WikiSlugSchema,
  content: z.string().nullable().optional(),
  titleSv: svTitle,
  contentSv: svContent,
  authorNote: z.string().max(2000).nullable().optional(),
  tags: z.array(z.string().max(50)).max(20).nullable().optional(),
  sortOrder: z.number().int().min(0).default(0),
});
export const CreatePageSchema = CreatePageFields.superRefine(svWholePage);

// The slug may change (the page's address): the old one becomes an alias that
// redirects to the page (wiki_page_aliases). The book may not.
export const UpdatePageSchema = CreatePageFields.partial()
  .omit({ bookId: true })
  .extend({ sortOrder: z.number().int().min(0).optional() })
  .superRefine(svWholePage);

export const BulkImportPageSchema = z.object({
  bookId: z.number().int().positive(),
  chapterId: z.number().int().positive().nullable().optional(),
  pages: z.array(z.object({
    title: z.string().min(1).max(200),
    slug: WikiSlugSchema,
    // The summary comes from the content, as for a page saved in the editor.
    content: z.string().nullable().optional(),
    tags: z.array(z.string().max(50)).max(20).nullable().optional(),
    sortOrder: z.number().int().min(0).default(0),
  })).min(1).max(100),
});

export type CreateBook = z.infer<typeof CreateBookSchema>;
export type UpdateBook = z.infer<typeof UpdateBookSchema>;
export type CreateChapter = z.infer<typeof CreateChapterSchema>;
export type UpdateChapter = z.infer<typeof UpdateChapterSchema>;
export type CreatePage = z.infer<typeof CreatePageSchema>;
export type UpdatePage = z.infer<typeof UpdatePageSchema>;
export type BulkImportPage = z.infer<typeof BulkImportPageSchema>;
