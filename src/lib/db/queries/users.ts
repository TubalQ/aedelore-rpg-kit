import { db } from "@/lib/db/client";
import { users, loginHistory } from "@/lib/db/schema";
import { anonymizeAccount } from "@/lib/db/shared-ops.mjs";
import { eq, and, isNull, desc, lt, sql } from "drizzle-orm";
import { parseUserAgent } from "@/lib/auth/user-agent";
import { LOGIN_HISTORY_DAYS } from "@/lib/auth/login-history-days";
import { readPreferences, type UpdateUserPreferencesInput, type UserPreferences } from "@/lib/schemas/preferences";

export async function getUserByEmail(email: string) {
  const [user] = await db
    .select()
    .from(users)
    .where(and(eq(users.email, email), isNull(users.deletedAt)))
    .limit(1);
  return user ?? null;
}

export async function getUserById(id: string) {
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, id))
    .limit(1);
  return user ?? null;
}

/**
 * Delete an account by anonymizing it, in one
 * transaction. What goes and what stays is described at anonymizeAccount in
 * shared-ops.mjs, which the operator's admin script runs too.
 */
export async function anonymizeUser(userId: string): Promise<{ providers: string[] }> {
  const { providers } = await db.$client.begin((tx) => anonymizeAccount(tx, userId));
  return { providers };
}

/** The palette and language the account remembers; null for no live account. */
export async function getUserPreferences(userId: string): Promise<UserPreferences | null> {
  const [row] = await db
    .select({ preferences: users.preferences })
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .limit(1);
  return row ? readPreferences(row.preferences) : null;
}

/**
 * Saves the given preferences on the account and returns all of them; null
 * for no live account. One atomic merge (rule 11): two devices saving the
 * palette and the language at once both land. A stored value that is not an
 * object is replaced instead of merged into.
 */
export async function updateUserPreferences(
  userId: string,
  patch: UpdateUserPreferencesInput,
): Promise<UserPreferences | null> {
  const [row] = await db
    .update(users)
    .set({
      preferences: sql`(CASE WHEN jsonb_typeof(${users.preferences}) = 'object' THEN ${users.preferences} ELSE '{}'::jsonb END) || ${JSON.stringify(patch)}::jsonb`,
    })
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .returning({ preferences: users.preferences });
  return row ? readPreferences(row.preferences) : null;
}

/** The account's own display name; null while it has none or for no live account. */
export async function getDisplayName(userId: string): Promise<string | null> {
  const [row] = await db
    .select({ displayName: users.displayName })
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .limit(1);
  return row?.displayName ?? null;
}

/** The two rules in the database that keep display names unique (drizzle/*_display_name.sql and the v1 one). */
const DISPLAY_NAME_UNIQUE = new Set(["idx_users_display_name_lower", "users_username_unique"]);

function isDisplayNameConflict(err: unknown): boolean {
  for (let e: unknown = err, depth = 0; e && depth < 3; depth++) {
    const pg = e as { code?: unknown; constraint_name?: unknown };
    if (pg.code === "23505" && typeof pg.constraint_name === "string" && DISPLAY_NAME_UNIQUE.has(pg.constraint_name)) return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

export type SetDisplayNameResult = { displayName: string } | { code: "displayNameTaken" } | null;

/**
 * Saves the account's display name, as DisplayNameSchema gave it (trimmed).
 * Another account with the same name in any case gets `displayNameTaken`;
 * the unique index decides, so two accounts saving one name at the same
 * moment cannot both get it. Null for no live account.
 */
export async function setDisplayName(userId: string, displayName: string): Promise<SetDisplayNameResult> {
  try {
    const [row] = await db
      .update(users)
      .set({ displayName })
      .where(and(eq(users.id, userId), isNull(users.deletedAt)))
      .returning({ displayName: users.displayName });
    return row?.displayName ? { displayName: row.displayName } : null;
  } catch (err) {
    if (isDisplayNameConflict(err)) return { code: "displayNameTaken" };
    throw err;
  }
}

/** Which client signed in. The web app is the only one that signs in here. */
export type LoginClient = "web";

export async function logLogin(
  userId: string | null,
  ip: string | null,
  userAgent: string | null,
  success: boolean,
  method: string,
  client: LoginClient = "web",
): Promise<void> {
  const { browser, os, device } = parseUserAgent(userAgent);
  await db.insert(loginHistory).values({
    userId,
    ipAddress: ip,
    userAgent,
    browser,
    os,
    device,
    client,
    success,
    method,
  });
  // Older than the retention: gone with the next sign-in (by the created_at index).
  await db.delete(loginHistory).where(lt(loginHistory.createdAt, sql`now() - make_interval(days => ${LOGIN_HISTORY_DAYS})`));
}

export async function getLoginHistory(userId: string, limit = 20) {
  return db
    .select()
    .from(loginHistory)
    .where(eq(loginHistory.userId, userId))
    .orderBy(desc(loginHistory.createdAt))
    .limit(limit);
}
