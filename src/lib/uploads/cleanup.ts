import { unlink } from "node:fs/promises";
import { join, posix } from "node:path";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { uploadsDir } from "@/lib/api/uploads-dir";
import { loggableError } from "@/lib/db/loggable-error";
import { REFERENCE_TABLES, isRemovableUpload, uploadPathsIn } from "./paths";

// Uploaded files that nothing refers to any more go when what used them is
// deleted for good (portraits, and the wiki's images). A row refers to an upload by its address, /api/media/<path> or the older
// /uploads/<path>, in a jsonb field (a character's avatarImage, landing data)
// or in wiki HTML (<img src>). Before a file goes, every table that can hold
// such an address is searched for the file's name, whatever the row's state:
// a character in the trash, another page, a stash entry, a palette, the
// landing data, the rules history. A name found anywhere keeps the file.
//
// Only the trees the app's own upload routes write can lose a file:
// portraits (images/character/), wiki images (wiki/, and images/wiki/ from
// the first version). The imported gallery and covers are also named by bare
// file names in the game data and in the code (the landing and login art), so
// they are never removed here.

/** The file names among `names` that some row of a reference table contains. */
export async function referencedNames(names: string[]): Promise<Set<string>> {
  if (names.length === 0) return new Set();
  const anyRow = sql.join(
    REFERENCE_TABLES.map((table) => sql`EXISTS (SELECT 1 FROM ${sql.identifier(table)} r WHERE strpos(row_to_json(r)::text, n) > 0)`),
    sql` OR `,
  );
  const list = sql.join(names.map((name) => sql`${name}`), sql`, `);
  const rows = Array.from(await db.execute(sql`SELECT n FROM unnest(ARRAY[${list}]::text[]) AS n WHERE ${anyRow}`)) as { n: string }[];
  return new Set(rows.map((r) => r.n));
}

/**
 * Removes the uploaded files the texts refer to that no row refers to any
 * more, and returns their paths. Run after the rows that used them are
 * deleted (their transaction committed). A file already gone counts as
 * removed; a failed check removes nothing and throws.
 */
export async function removeUnreferencedUploads(texts: string[], root: string = uploadsDir()): Promise<string[]> {
  const candidates = [...new Set(texts.flatMap(uploadPathsIn))].filter(isRemovableUpload);
  if (candidates.length === 0) return [];
  const kept = await referencedNames([...new Set(candidates.map((p) => posix.basename(p)))]);
  const removed: string[] = [];
  for (const path of candidates) {
    if (kept.has(posix.basename(path))) continue;
    try {
      await unlink(join(root, path));
      removed.push(path);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") removed.push(path);
      else throw err;
    }
  }
  return removed;
}

/**
 * removeUnreferencedUploads for what deleted rows left behind (the rows as
 * the DELETE returned them). The deletion itself has happened, so a failure
 * here is logged for the operator and does not fail it; a file kept by
 * mistake only takes disk space.
 */
export async function removeUploadsLeftBy(rows: unknown[], root?: string): Promise<void> {
  if (rows.length === 0) return;
  try {
    const removed = await removeUnreferencedUploads(rows.map((row) => JSON.stringify(row) ?? ""), root);
    if (removed.length > 0) console.info(`[uploads] removed ${removed.length} file(s) no row refers to any more`);
  } catch (err) {
    console.error("[uploads] could not remove the files of deleted rows", loggableError(err));
  }
}
