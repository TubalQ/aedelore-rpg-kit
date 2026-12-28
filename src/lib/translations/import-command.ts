import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { importGameTexts, type GameTextImport } from "@/lib/db/queries/game-text-translations";
import { importWikiTranslations, type WikiImport } from "@/lib/db/queries/wiki-translations";
import { loadActiveSystemStrict, loadCreaturesStrict } from "@/systems/load";
import { parseTranslationsFile } from "./file";

// The operator command import-translations (scripts/admin.mjs): a file with texts in a further language becomes what its
// readers see. Bundled for admin.mjs as catalog-import is (npm run build:ops,
// see lib/campaign/catalog-import-command.ts).

/** What the command did or would do, as lines for the operator; or why it changed nothing. */
export type TranslationsImportOutcome = { ok: true; lines: string[] } | { ok: false; refusal: string; details?: string[] };

/** As admin.mjs: a lock the app holds is waited for this long, then the command gives up. */
const LOCK_TIMEOUT_MS = 10_000;
/** The most addresses or problems the command lists by name. */
const LISTED = 100;
/** As many missing game texts per kind, each cut to this length. */
const LISTED_TEXTS = 10;
const TEXT_SHOWN = 60;

/** Thrown at the end of a dry run, to roll the transaction back. */
class DryRun extends Error {}

/** Thrown to roll back with what is wrong. */
class Refused extends Error {
  constructor(readonly problems: string[]) {
    super("refused");
  }
}

const listed = (items: readonly string[], most = LISTED): string[] =>
  items.length > most ? [...items.slice(0, most), `and ${items.length - most} more`] : [...items];
const short = (text: string): string => JSON.stringify(text.length > TEXT_SHOWN ? `${text.slice(0, TEXT_SHOWN)}...` : text);

function report(locale: string, done: WikiImport, dryRun: boolean): string[] {
  return [
    `${dryRun ? "would import" : "imported"} the wiki's texts in ${locale}: ${done.added} new, ${done.changed} changed, ${done.unchanged} as they were`,
    `  ${done.total - done.missing.length} of ${done.total} books, chapters and pages are in ${locale}`,
    ...(done.missing.length > 0 ? [`  missing (shown in English): ${listed(done.missing).join(", ")}`] : []),
    ...(done.outdated.length > 0 ? [`  the English has changed since the translation: ${listed(done.outdated).join(", ")}`] : []),
  ];
}

function reportGameTexts(locale: string, kinds: readonly GameTextImport[], dryRun: boolean): string[] {
  const sum = (of: (k: GameTextImport) => number): number => kinds.reduce((n, k) => n + of(k), 0);
  return [
    `${dryRun ? "would import" : "imported"} the game data's texts in ${locale}: ${sum((k) => k.added)} new, ${sum((k) => k.changed)} changed, ${sum((k) => k.unchanged)} as they were`,
    ...kinds.flatMap((k) => [
      `  ${k.kind}: ${k.total - k.missing.length} of ${k.total} texts are in ${locale}`,
      ...(k.missing.length > 0 ? [`    missing (shown in English): ${listed(k.missing.map(short), LISTED_TEXTS).join(", ")}`] : []),
    ]),
  ];
}

/** Runs the command in one transaction; a dry run rolls it back. Closes the database client when done. */
export async function runTranslationsImport(req: { text: string; dryRun: boolean }): Promise<TranslationsImportOutcome> {
  const refused = (problems: string[]): TranslationsImportOutcome => ({ ok: false, refusal: "the file cannot be imported; nothing changed", details: listed(problems) });
  try {
    const parsed = parseTranslationsFile(req.text);
    if (!parsed.ok) return refused(parsed.problems);
    const { locale, wiki, data } = parsed.file;
    const live = { ...(await loadActiveSystemStrict()), creatures: await loadCreaturesStrict() };
    let lines: string[] = [];
    try {
      await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT set_config('lock_timeout', ${String(LOCK_TIMEOUT_MS)}, true)`);
        const done = await importWikiTranslations(tx, locale, wiki);
        const texts = await importGameTexts(tx, locale, data, live);
        const problems = [done, texts].flatMap((part) => ("problems" in part ? part.problems : []));
        if ("problems" in done || "problems" in texts) throw new Refused(problems);
        lines = [...report(locale, done, req.dryRun), ...reportGameTexts(locale, texts.kinds, req.dryRun)];
        if (req.dryRun) throw new DryRun();
      });
    } catch (err) {
      if (err instanceof DryRun) return { ok: true, lines: [...lines, "dry run: rolled back, nothing changed"] };
      if (err instanceof Refused) return refused(err.problems);
      throw err;
    }
    return { ok: true, lines };
  } finally {
    await db.$client.end({ timeout: 5 });
  }
}
