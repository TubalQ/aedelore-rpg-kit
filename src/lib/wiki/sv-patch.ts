import type { SvKey } from "@/lib/schemas/wiki";

// What an editor sends for a Swedish version (wiki-admin: page, book and
// chapter). The form holds each Swedish field as a string ("" for none); the
// server holds null for none. Only a changed version is sent, so a form opened
// before a data load can never null what the load wrote, and a version is
// always sent whole, as the update schemas want it.

type SvForm<K extends string> = Record<SvKey<K>, string>;
type SvStored<K extends string> = Partial<Record<SvKey<K>, string | null>>;
export type SvPatch<K extends string> = Partial<Record<SvKey<K>, string | null>>;

/** The Swedish keys of these fields, in their order (WIKI_LOCALIZED's lists). */
export const svKeysOf = <K extends string>(keys: readonly K[]): SvKey<K>[] => keys.map((k) => `${k}Sv` as SvKey<K>);

/** Whether every Swedish field of the form is blank: the version is removed on save. */
export function svBlank<K extends string>(keys: readonly K[], sent: SvForm<K>): boolean {
  return svKeysOf(keys).every((k) => sent[k].trim() === "");
}

/**
 * The Swedish part of a PATCH body: nothing when the form holds what was
 * loaded; every key null when all of it is blank (the version is removed);
 * otherwise every key, the title trimmed and a blank optional field as null.
 * `keys[0]` is the title. `textKey` names the field that is the version's
 * text (a page's content): it is sent as it is, "" included.
 */
export function svPatch<K extends string>(keys: readonly K[], sent: SvForm<K>, loaded: SvStored<K>, textKey?: K): SvPatch<K> {
  const svKeys = svKeysOf(keys);
  const textSvKey = textKey === undefined ? undefined : svKeysOf([textKey])[0];
  if (svKeys.every((k) => sent[k] === (loaded[k] ?? ""))) return {};
  const out: SvPatch<K> = {};
  if (svBlank(keys, sent)) {
    for (const k of svKeys) out[k] = null;
    return out;
  }
  svKeys.forEach((k, i) => {
    const value = sent[k];
    const isText = k === textSvKey;
    out[k] = i === 0 ? value.trim() : isText || value.trim() !== "" ? value : null;
  });
  return out;
}

/** Whether the form has Swedish text without a Swedish title, which cannot be saved. */
export function svIncomplete<K extends string>(keys: readonly K[], sent: SvForm<K>): boolean {
  const [title, ...rest] = svKeysOf(keys);
  return title !== undefined && sent[title].trim() === "" && rest.some((k) => sent[k].trim() !== "");
}

/** Whether saving the form removes a Swedish version that exists. */
export function svRemoves<K extends string>(keys: readonly K[], sent: SvForm<K>, loaded: SvStored<K>): boolean {
  const [title] = svKeysOf(keys);
  return title !== undefined && loaded[title] != null && svBlank(keys, sent);
}
