import { tBodyPart, tClass, translate } from "@/lib/i18n";
import type { Locale } from "@/lib/schemas/preferences";
import { gameTableRef, type GameTableRef } from "./game-tables";

/** A game table's name in the editor ("Abilities: Warrior"), with the part in the reader's language. */
export function gameTableName({ table, of, view }: GameTableRef, locale: Locale): string {
  const kind = translate(`gameTable.kind.${table}`, locale);
  const part = of === undefined ? undefined : table === "abilities" ? tClass(of, locale) : table === "armor" ? tBodyPart(of, locale) : of;
  const name =
    part !== undefined
      ? translate("gameTable.part", locale, { table: kind, of: part })
      : table === "weapons" || table === "armor"
        ? translate("gameTable.all", locale, { table: kind })
        : kind;
  return view === "compact" ? translate("gameTable.compact", locale, { name }) : name;
}

/** The line the editor shows for a placeholder, from its attributes. */
export function describeGameTable(htmlAttrs: Record<string, string>, locale: Locale): string {
  const id = htmlAttrs["data-game-table"] ?? "";
  const attrs = (["data-of", "data-view"] as const)
    .flatMap((k) => (htmlAttrs[k] === undefined ? [] : [`${k}="${htmlAttrs[k].replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`]))
    .join(" ");
  const ref = gameTableRef(id, attrs);
  return translate("wikiAdmin.gameTableBlock", locale, { name: ref ? gameTableName(ref, locale) : id });
}
