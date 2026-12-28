import { sql, type SQL } from "drizzle-orm";

/**
 * The name another person sees for an account: its display name,
 * else the name of its character where they meet, else null, which the page
 * shows as "Player" (campaign.unnamedPlayer). The account name from the
 * sign-in (users.name) is never part of it: Keycloak's first and last name
 * stay with the account itself.
 */
export function shownName(displayName: SQL, characterName: SQL = sql`NULL`): SQL<string | null> {
  return sql<string | null>`COALESCE(NULLIF(${displayName}, ''), NULLIF(${characterName}, ''))`;
}
