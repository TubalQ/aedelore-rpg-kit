import { and, eq, sql } from "drizzle-orm";
import type { db } from "@/lib/db/client";
import { SYSTEM } from "@/lib/db/queries/system-data";
import { systemDataTranslations } from "@/lib/db/schema";
import { GAME_TEXT_KINDS, translatableTexts, type GameTextKind, type KindData } from "@/lib/i18n/game-texts";
import type { Locale } from "@/lib/schemas/preferences";
import type { DataTexts } from "@/lib/translations/file";

// Writing the game data's texts in a further language
// (system_data_translations), for the operator command import-translations.
// They are read with the data itself, in system-data.ts.

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface GameTextImport {
  kind: GameTextKind;
  added: number;
  changed: number;
  unchanged: number;
  /** Every text of the live data a reader sees, and those without a translation after the import. */
  total: number;
  missing: string[];
}

/**
 * Writes the texts as the live data's texts in `locale`: all of them, or none
 * when one is not a text of the live data (it has changed since it was
 * translated, or nobody sees it). What is stored already and not in the file
 * stays, and the same file can be imported again. Says what each kind lacks.
 */
export async function importGameTexts(tx: Tx, locale: Locale, data: DataTexts, live: KindData): Promise<{ kinds: GameTextImport[] } | { problems: string[] }> {
  const wanted = new Map(GAME_TEXT_KINDS.map((kind) => [kind, [...translatableTexts(kind, live[kind]).keys()]]));
  const problems = GAME_TEXT_KINDS.flatMap((kind) => {
    const known = new Set(wanted.get(kind));
    return Object.keys(data[kind] ?? {}).flatMap((english) => (known.has(english) ? [] : [`${kind} > ${JSON.stringify(english)}: the game data has no such English text to translate`]));
  });
  if (problems.length > 0) return { problems };

  const ofLocale = and(eq(systemDataTranslations.system, SYSTEM), eq(systemDataTranslations.locale, locale));
  const rows = await tx.select({ kind: systemDataTranslations.kind, texts: systemDataTranslations.texts }).from(systemDataTranslations).where(ofLocale).for("update");
  const stored = new Map(rows.map((r) => [r.kind, new Map(Object.entries(r.texts))]));
  const kinds: GameTextImport[] = [];
  for (const kind of GAME_TEXT_KINDS) {
    const old = stored.get(kind) ?? new Map<string, string>();
    const entries = Object.entries(data[kind] ?? {});
    const added = entries.filter(([english]) => !old.has(english)).length;
    const unchanged = entries.filter(([english, text]) => old.get(english) === text).length;
    if (unchanged < entries.length) {
      await tx
        .insert(systemDataTranslations)
        .values({ system: SYSTEM, kind, locale, texts: Object.fromEntries(entries) })
        .onConflictDoUpdate({
          target: [systemDataTranslations.system, systemDataTranslations.kind, systemDataTranslations.locale],
          set: { texts: sql`${systemDataTranslations.texts} || excluded.texts`, updatedAt: new Date() },
        });
    }
    const has = new Set([...old.keys(), ...entries.map(([english]) => english)]);
    const all = wanted.get(kind) ?? [];
    kinds.push({ kind, added, changed: entries.length - added - unchanged, unchanged, total: all.length, missing: all.filter((english) => !has.has(english)) });
  }
  return { kinds };
}
