import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { getSettingsStrict } from "@/lib/db/queries/app-settings";
import { CodedHttpError } from "@/lib/api/http-error";

// The data budget per account: the counts
// in limits.ts cap rows, and this caps bytes. An account's data is its
// characters and the sessions and stash entries of the campaigns it owns,
// the trash included, summed over data_bytes (the stored column of
// drizzle/<nr>_data_bytes). It is checked when a character, session or
// stash entry is created, a hand-over's new entry included, when a member
// takes over a campaign (campaign-transfer.ts), and on the writes that make
// data bigger: the sheet's and the session's saves (with the stash entries a
// session save writes), the stash page's, and a hand-over to a character,
// counted against the character's owner. A write
// that does not grow it always goes through, so an account over the budget
// can always shrink. The DM endpoints for one value of a sheet (HP, XP,
// locks, an equipment's HP), a rest and the spent steal try are not
// checked: they write a number or two.
// The refusal is a 413, final for the autosave. Its own module, without
// next-auth, so the query layer checks inside the write's transaction and a
// refusal rolls it back.

type Db = typeof db;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Conn = Db | Tx;

const MB = 1024 * 1024;

/** The bytes an account's data takes, the trash included. */
export async function accountDataBytes(conn: Conn, userId: string): Promise<number> {
  const [row] = Array.from(
    await conn.execute(sql`
      SELECT (
        (SELECT coalesce(sum(ch.data_bytes), 0) FROM characters ch WHERE ch.user_id = ${userId})
        + (SELECT coalesce(sum(s.data_bytes), 0) FROM game_sessions s JOIN campaigns c ON c.id = s.campaign_id WHERE c.user_id = ${userId})
        + (SELECT coalesce(sum(i.data_bytes), 0) FROM campaign_items i JOIN campaigns c ON c.id = i.campaign_id WHERE c.user_id = ${userId})
      )::float8 AS bytes
    `),
  ) as { bytes: number }[];
  return row?.bytes ?? 0;
}

/** The account a campaign's sessions and stash count against: its DM's. Null for no campaign. */
export async function campaignOwner(conn: Conn, campaignId: number): Promise<string | null> {
  const [row] = Array.from(await conn.execute(sql`SELECT user_id FROM campaigns WHERE id = ${campaignId}`)) as { user_id: string }[];
  return row?.user_id ?? null;
}

/**
 * After a write, inside its transaction: the budget in MB when the write left
 * the account's data bigger than `before` and over limits.accountMb, null
 * when it is within it.
 */
export async function budgetExceeded(tx: Tx, userId: string, before = 0): Promise<number | null> {
  const after = await accountDataBytes(tx, userId);
  if (after <= before) return null;
  // Through the transaction, as every read in it: a read on the pool would
  // wait for a second connection while this one is held.
  const { limits } = await getSettingsStrict(tx);
  return after > limits.accountMb * MB ? limits.accountMb : null;
}

/**
 * After a write, inside its transaction: 413 accountOverBudget, which rolls
 * the transaction back, when the write left the account's data bigger than
 * `before` and over limits.accountMb. A create leaves `before` out: it always
 * adds data.
 */
export async function assertWithinBudget(tx: Tx, userId: string, before = 0): Promise<void> {
  const max = await budgetExceeded(tx, userId, before);
  if (max !== null) throw new CodedHttpError(413, "accountOverBudget", { max });
}
