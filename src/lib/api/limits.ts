import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { getSettings, getSettingsStrict, type DataLimits } from "@/lib/db/queries/app-settings";
import { CodedHttpError } from "@/lib/api/http-error";
import type { ApiErrorCode } from "@/lib/api/error-codes";
import { stashKindsCountedWith, type StashKind } from "@/lib/schemas/stash";

// Limits on stored data. The values live in
// app_settings (DataLimits), so an admin changes them without a build. The
// counts are checked before a create, and count what is in the trash too,
// since a trashed row stays stored, so create, trash and create again would
// otherwise grow the database without end. A restore checks that the live
// rows stay under the limit, so trash, create and restore cannot pass it
// either. Two creates at the very same moment can pass one over, which is
// fine for a cap against abuse. The 4 MB row cap is a CHECK in the database
// (drizzle/0011) and cannot be passed.

type Tx = Parameters<Parameters<(typeof db)["transaction"]>[0]>[0];

/**
 * The limits, read through `tx` when the check runs inside a transaction (a
 * read on the pool would wait for a second connection while it holds one).
 */
async function limitsIn(tx?: Tx): Promise<DataLimits> {
  return (tx ? await getSettingsStrict(tx) : await getSettings()).limits;
}

/** 413 when one top-level field of `data` is larger than the field limit. */
export async function assertFieldSizes(data: Record<string, unknown> | undefined, tx?: Tx): Promise<void> {
  if (!data) return;
  const limits = await limitsIn(tx);
  const max = limits.fieldKb * 1024;
  for (const [key, value] of Object.entries(data)) {
    const bytes = Buffer.byteLength(JSON.stringify(value) ?? "", "utf8");
    if (bytes > max) throw new CodedHttpError(413, "fieldTooLarge", { field: key, max: limits.fieldKb });
  }
}

type Counted = "characters" | "campaigns" | "sessions";
type Limit = keyof DataLimits;

/** The rows counted against a limit: all of them, or only the live ones (not in the trash). */
type Rows = "all" | "live";

const COUNTS: Record<Counted, { code: ApiErrorCode; limit: Limit; query: (owner: string | number, rows: Rows) => ReturnType<typeof sql> }> = {
  characters: {
    code: "tooManyCharacters",
    limit: "charactersPerUser",
    query: (userId, rows) => sql`SELECT count(*)::int AS n FROM characters WHERE user_id = ${userId}${live(rows)}`,
  },
  campaigns: {
    code: "tooManyCampaigns",
    limit: "campaignsPerUser",
    // A ready campaign in the admin's catalog is no campaign of theirs to play: not counted.
    query: (userId, rows) => sql`SELECT count(*)::int AS n FROM campaigns WHERE user_id = ${userId} AND catalog_status IS NULL${live(rows)}`,
  },
  sessions: {
    code: "tooManySessions",
    limit: "sessionsPerCampaign",
    query: (campaignId, rows) => sql`SELECT count(*)::int AS n FROM game_sessions WHERE campaign_id = ${campaignId}${live(rows)}`,
  },
};

function live(rows: Rows): ReturnType<typeof sql> {
  return rows === "live" ? sql` AND deleted_at IS NULL` : sql``;
}

async function assertCount(code: ApiErrorCode, limit: Limit, query: ReturnType<typeof sql>, tx?: Tx): Promise<void> {
  const max = (await limitsIn(tx))[limit];
  const [row] = Array.from(await (tx ?? db).execute(query)) as { n: number }[];
  if ((row?.n ?? 0) >= max) throw new CodedHttpError(409, code, { max });
}

/**
 * 409 when the owner (a user, or a campaign) already has the most allowed,
 * the trash included: before a create.
 */
export async function assertUnderCount(what: Counted, owner: string | number, tx?: Tx): Promise<void> {
  const spec = COUNTS[what];
  await assertCount(spec.code, spec.limit, spec.query(owner, "all"), tx);
}

/**
 * 409 (restoreOverLimit) when the owner already has the most allowed live,
 * before a restore from the trash: the row being restored is in the trash,
 * so it is not counted.
 */
export async function assertRestoreUnderCount(what: Counted, owner: string | number): Promise<void> {
  const spec = COUNTS[what];
  await assertCount("restoreOverLimit", spec.limit, spec.query(owner, "live"));
}

/**
 * 409 when the campaign's stash already has the most entries allowed of the
 * kinds counted with `kind` (StashKindSpec.limitGroup): items and equipment
 * together, NPCs on their own.
 */
export async function assertStashUnderCount(campaignId: number, kind: StashKind, tx?: Tx): Promise<void> {
  const kinds = sql.join(stashKindsCountedWith(kind).map((k) => sql`${k}`), sql`, `);
  await assertCount("tooManyStashEntries", "stashPerCampaign", sql`SELECT count(*)::int AS n FROM campaign_items WHERE campaign_id = ${campaignId} AND kind IN (${kinds})`, tx);
}
