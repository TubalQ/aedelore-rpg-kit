import { posix } from "node:path";
import { NON_REFERENCE_TABLES, REMOVABLE_UPLOAD_DIRS } from "@/lib/db/shared-ops.mjs";

// Upload addresses in stored text, and which uploaded files the app may
// remove (cleanup.ts). Pure, so it is tested without a database.

// The folders whose files may be removed and the tables that hold no upload
// address live in shared-ops.mjs, which the operator's scripts/admin.mjs uses
// too, so the app and the operator's script cannot disagree about them.
export { NON_REFERENCE_TABLES, REMOVABLE_UPLOAD_DIRS };

/** Tables whose rows can hold an upload address; each row is searched as a whole. */
export const REFERENCE_TABLES = [
  "users",
  "campaigns",
  "campaign_items",
  "characters",
  "game_sessions",
  "wiki_books",
  "wiki_chapters",
  "wiki_pages",
  "wiki_translations",
  "system_data",
  "system_data_translations",
  "system_data_history",
  "app_settings",
  "ui_text",
] as const;

const UPLOAD_ADDRESS = /\/(?:api\/media|uploads)\/([A-Za-z0-9._~%\-/]+)/g;

/** The paths under the uploads tree that a text refers to, each once. */
export function uploadPathsIn(text: string): string[] {
  const paths = new Set<string>();
  for (const match of text.matchAll(UPLOAD_ADDRESS)) {
    let path: string;
    try {
      path = decodeURIComponent(match[1]);
    } catch {
      continue; // a broken %-escape is no file the app wrote
    }
    // Only a plain path: ".", ".." or "//" could name another file than it seems to.
    if (posix.normalize(path) !== path || path.startsWith("/") || path.split("/").some((s) => s === "." || s === "..")) continue;
    paths.add(path);
  }
  return [...paths];
}

/** Whether a path is in a folder whose files may be removed, and names a file. */
export function isRemovableUpload(path: string): boolean {
  return REMOVABLE_UPLOAD_DIRS.some((dir) => path.startsWith(dir)) && !path.endsWith("/") && posix.basename(path) !== "";
}
