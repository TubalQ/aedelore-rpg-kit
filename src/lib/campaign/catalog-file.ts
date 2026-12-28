import { z } from "zod";
import { CreateCampaignSchema } from "@/lib/schemas/campaign";
import { SessionDataSchema, UpdateSessionSchema } from "@/lib/schemas/session";
import { STASH_KINDS, StashContentSchema, type StashContent } from "@/lib/schemas/stash";
import { sanitizeDataPatch } from "@/lib/schemas/tolerant";
import { clearCharacterRefs, remapSessionData, toPlannedSession } from "@/lib/campaign/ready-import";

// A campaign exported as a file, for the operator command
// catalog-import (scripts/admin.mjs): the campaign row, its sessions and its
// stash, each row as Postgres' to_jsonb gives it (snake_case keys; columns
// not read here are ignored):
//
//   { "campaign": { "name", "description", ... },
//     "sessions": [ { "session_number", "title", "location", "game_location", "data", "deleted_at", ... } ],
//     "stash": [ { "id", "kind", "data", "sort_order", ... } ] }
//
// Every part is checked with the schema the app writes it with: the name and
// description as a new campaign's, a session's title and places as a session
// save's, its data as a session save's (sanitizeDataPatch: unknown keys and
// bad values refused), a stash entry as the stash page's (StashContentSchema).
// A problem anywhere refuses the whole file. The ids in the file are the old
// campaign's: the import gives the entries new ones and points the sessions
// at them (catalogSessions).

const OldId = z.number().int().positive();

const FileCampaignSchema = z.object({
  name: CreateCampaignSchema.shape.name,
  description: CreateCampaignSchema.shape.description.nullable(),
});

const FileSessionSchema = z.object({
  session_number: z.number().int(),
  title: UpdateSessionSchema.shape.title.nullable(),
  location: UpdateSessionSchema.shape.location.nullable(),
  game_location: UpdateSessionSchema.shape.gameLocation.nullable(),
  // A session in the old campaign's trash is left out, as the import of a ready campaign does.
  deleted_at: z.string().nullable().optional(),
  data: z.record(z.string(), z.unknown()).nullable(),
});

const FileStashSchema = z.object({
  id: OldId,
  kind: z.enum(STASH_KINDS),
  data: z.unknown(),
  sort_order: z.number().int().nullable().optional(),
});

const CatalogFileSchema = z.object({
  campaign: FileCampaignSchema,
  sessions: z.array(FileSessionSchema),
  stash: z.array(FileStashSchema),
});

/** One session of the file, checked, in the order it is imported. */
export type CatalogFileSession = {
  oldNumber: number;
  title: string;
  location: string | null;
  gameLocation: string | null;
  data: Record<string, unknown>;
};

/** One stash entry of the file, checked: its old id and its content as the stash page stores it. */
export type CatalogFileStashEntry = { oldId: number; content: StashContent; sortOrder: number };

/** A campaign file that passed every check. */
export type CatalogFile = {
  campaign: { name: string; description: string };
  /** The live sessions, by session_number. */
  sessions: CatalogFileSession[];
  /** Sessions that were in the old campaign's trash, left out. */
  trashedSessions: number;
  stash: CatalogFileStashEntry[];
};

export type CatalogFileResult = { ok: true; file: CatalogFile } | { ok: false; problems: string[] };

/** At most this many problems are listed; the rest are counted. */
const MAX_PROBLEMS = 20;

function pathOf(prefix: string, path: readonly PropertyKey[]): string {
  return path.reduce<string>((out, part) => (typeof part === "number" ? `${out}[${part}]` : out ? `${out}.${String(part)}` : String(part)), prefix);
}

const issuesOf = (prefix: string, error: z.ZodError): string[] => error.issues.map((i) => `${pathOf(prefix, i.path)}: ${i.message}`);

/** The file's text checked as a whole: the campaign to import, or every problem found. */
export function parseCatalogFile(text: string): CatalogFileResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, problems: ["the file is not valid JSON"] };
  }
  const shape = CatalogFileSchema.safeParse(raw);
  if (!shape.success) return { ok: false, problems: limited(issuesOf("", shape.error)) };
  const { campaign, sessions, stash } = shape.data;
  const problems: string[] = [];

  const seenIds = new Set<number>();
  const placeNames = new Map<string, number>();
  const entries: CatalogFileStashEntry[] = [];
  stash.forEach((row, i) => {
    if (seenIds.has(row.id)) problems.push(`stash[${i}].id: ${row.id} is in the file twice`);
    seenIds.add(row.id);
    const content = StashContentSchema.safeParse({ kind: row.kind, data: row.data });
    if (!content.success) {
      problems.push(...issuesOf(`stash[${i}]`, content.error));
      return;
    }
    if (content.data.kind === "place") {
      // The campaign's place names are unique in any case (PLACE_NAME_INDEX).
      const key = content.data.data.name.trim().toLowerCase();
      const first = placeNames.get(key);
      if (first !== undefined) problems.push(`stash[${i}].data.name: the place ${JSON.stringify(content.data.data.name)} is also stash[${first}]`);
      else placeNames.set(key, i);
    }
    entries.push({ oldId: row.id, content: content.data, sortOrder: row.sort_order ?? 0 });
  });

  const live = sessions.map((s, i) => ({ s, i })).filter(({ s }) => s.deleted_at == null);
  const seenNumbers = new Map<number, number>();
  const checked: CatalogFileSession[] = [];
  for (const { s, i } of live) {
    const first = seenNumbers.get(s.session_number);
    if (first !== undefined) problems.push(`sessions[${i}].session_number: ${s.session_number} is also sessions[${first}]`);
    else seenNumbers.set(s.session_number, i);
    const data = sanitizeDataPatch(SessionDataSchema, s.data ?? {});
    if (!data.ok) {
      if (data.unknownKeys.length > 0) problems.push(`sessions[${i}].data: unknown keys ${data.unknownKeys.join(", ")}`);
      problems.push(...data.invalid.map((f) => `sessions[${i}].data.${f.field}: ${f.message}`));
      continue;
    }
    checked.push({ oldNumber: s.session_number, title: s.title ?? "", location: s.location ?? null, gameLocation: s.game_location ?? null, data: data.patch });
  }

  if (problems.length > 0) return { ok: false, problems: limited(problems) };
  checked.sort((a, b) => a.oldNumber - b.oldNumber);
  return {
    ok: true,
    file: {
      campaign: { name: campaign.name, description: campaign.description ?? "" },
      sessions: checked,
      trashedSessions: sessions.length - live.length,
      stash: entries,
    },
  };
}

function limited(problems: string[]): string[] {
  if (problems.length <= MAX_PROBLEMS) return problems;
  return [...problems.slice(0, MAX_PROBLEMS), `and ${problems.length - MAX_PROBLEMS} more`];
}

/** The old stash ids mapped to the new ones, remembering every id asked for that has no copy. */
class RecordingIdMap extends Map<number, number> {
  readonly missing = new Set<number>();

  override get(id: number): number | undefined {
    const found = super.get(id);
    if (found === undefined) this.missing.add(id);
    return found;
  }
}

/** A session as it is inserted: numbered from 1, its data planned and pointing at the new entries. */
export type CatalogSession = Omit<CatalogFileSession, "oldNumber"> & { sessionNumber: number };

/**
 * The file's sessions as the import of a ready campaign makes its copies
 * (importReadyCampaign): numbered from 1 in the file's order, every stash
 * reference pointing at the new entry (`idMap`, old id to new), nothing
 * shared with a character, only the planning. A reference to an id the file
 * has no entry for becomes null, as a missing one does in that import; those
 * ids are listed in `dropped`.
 */
export function catalogSessions(file: CatalogFile, idMap: ReadonlyMap<number, number>): { sessions: CatalogSession[]; dropped: number[] } {
  const ids = new RecordingIdMap(idMap);
  const sessions = file.sessions.map(({ oldNumber: _old, data, ...rest }, i) => ({
    ...rest,
    sessionNumber: i + 1,
    data: toPlannedSession(clearCharacterRefs(remapSessionData(data, ids))),
  }));
  return { sessions, dropped: [...ids.missing].sort((a, b) => a - b) };
}
