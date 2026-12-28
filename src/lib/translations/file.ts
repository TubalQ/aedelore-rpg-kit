import { z } from "zod";
import { isGameTextKind, type GameTextKind } from "@/lib/i18n/game-texts";
import { TRANSLATED_LOCALES } from "@/lib/i18n/locales";

// The file of the operator command import-translations (import-command.ts):
// { locale, wiki: { "<book>": {...}, "<book>/<chapter or page>": {...} },
//   (chapter:<book>/<slug> and page:<book>/<slug> where both have the address)
//   data: { "<kind>": { "<English text>": "<text>" } } }.

/** Postgres text cannot hold a NUL byte. */
const text = z.string().refine((s) => !s.includes(String.fromCharCode(0)), "has a NUL character");
const title = text.pipe(z.string().trim().min(1).max(200));
/**
 * The English the text was translated from (wikiSourceHash). Required: without
 * it a file imported again would bring back a text made from an older English,
 * which may show what the page hides now.
 */
const source = z.string({ error: "is missing: the sha256 of the English title, a line break and the English text it was translated from" }).regex(/^[0-9a-f]{64}$/, "is not a source hash");

/** A book or a chapter (`description`), or a page (`content`). A page's summary comes from its text, never from here. */
const WikiEntrySchema = z.strictObject({ title, description: text.pipe(z.string().trim().min(1).max(2000)).optional(), content: text.optional(), source });
export type WikiEntry = z.infer<typeof WikiEntrySchema>;

/** The game data's texts: per kind, from the English text to the translated one (lib/i18n/game-texts.ts). */
export type DataTexts = Partial<Record<GameTextKind, Record<string, string>>>;
const DataTextsSchema = z
  .record(z.string(), z.record(text, text.refine((s) => s.trim() !== "", "is empty").pipe(z.string().max(10_000))))
  .superRefine((data, ctx) => {
    for (const kind of Object.keys(data)) if (!isGameTextKind(kind)) ctx.addIssue({ code: "custom", path: [kind], message: "there is no such kind of game data" });
  });

const TranslationsFileSchema = z.strictObject({
  locale: z.string().refine((l) => TRANSLATED_LOCALES.some((t) => t === l), `must be one of ${TRANSLATED_LOCALES.join(", ")}`),
  wiki: z.record(z.string(), WikiEntrySchema).default({}),
  data: DataTextsSchema.default({}),
});

export type TranslationsFile = { locale: (typeof TRANSLATED_LOCALES)[number]; wiki: Record<string, WikiEntry>; data: DataTexts };

export function parseTranslationsFile(raw: string): { ok: true; file: TranslationsFile } | { ok: false; problems: string[] } {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, problems: ["the file is not valid JSON"] };
  }
  const parsed = TranslationsFileSchema.safeParse(data);
  if (!parsed.success) {
    return { ok: false, problems: parsed.error.issues.map((i) => `${i.path.map(String).join(" > ") || "the file"}: ${i.message}`) };
  }
  const locale = TRANSLATED_LOCALES.find((l) => l === parsed.data.locale);
  if (!locale) return { ok: false, problems: ["locale: not a language to import"] };
  const { wiki, data: texts } = parsed.data;
  if (Object.keys(wiki).length === 0 && Object.values(texts).every((own) => Object.keys(own).length === 0)) return { ok: false, problems: ["the file holds no texts"] };
  return { ok: true, file: { locale, wiki, data: texts } };
}
