import { useState } from "react";
import { WIKI_PAGE_EDITED, type AdminWikiPage } from "@/lib/schemas/wiki";
import { svIncomplete, svKeysOf, svRemoves } from "@/lib/wiki/sv-patch";
import type { PageFields } from "./page-fields-form";

/** The Swedish fields the editor writes (titleSv, contentSv), from WIKI_PAGE_EDITED. */
const PAGE_SV_KEYS = svKeysOf(WIKI_PAGE_EDITED);
type PageSv = Pick<PageFields, (typeof PAGE_SV_KEYS)[number]>;

/** The Swedish part of the form, as svPatch takes it. */
export const svOf = (f: PageFields): PageSv => ({ titleSv: f.titleSv, contentSv: f.contentSv });

/**
 * The page editor's Swedish version: its fields, the key of its editor (a
 * new key remounts it, since WikiEditor reads its content when it mounts),
 * and the question before a save removes a saved Swedish version.
 */
export function usePageSv(
  fields: PageFields | null,
  setField: <K extends keyof PageFields>(key: K, value: PageFields[K]) => void,
  loaded: AdminWikiPage | undefined,
): {
  editorKey: number;
  incomplete: boolean;
  setSv: (key: keyof PageSv, value: string) => void;
  /** Puts these texts in the Swedish fields and remounts its editor; the form as it is then. */
  replaceSv: (sv: PageSv) => PageFields | null;
  /** Whether `sent` may be saved now: the first save that removes the Swedish version only asks. */
  maySave: (sent: PageFields, asked?: boolean) => boolean;
} {
  const [editorKey, setEditorKey] = useState(0);
  const [confirming, setConfirming] = useState(false);

  return {
    editorKey,
    incomplete: fields ? svIncomplete(WIKI_PAGE_EDITED, svOf(fields)) : false,
    setSv: (key, value) => {
      setField(key, value);
      setConfirming(false);
    },
    replaceSv: (sv) => {
      for (const key of PAGE_SV_KEYS) setField(key, sv[key]);
      setEditorKey((k) => k + 1);
      setConfirming(false);
      return fields ? { ...fields, ...sv } : null;
    },
    maySave: (sent, asked = false) => {
      if (!asked && !confirming && loaded && svRemoves(WIKI_PAGE_EDITED, svOf(sent), loaded)) {
        setConfirming(true);
        return false;
      }
      setConfirming(false);
      return true;
    },
  };
}
