// The tables whose changes the live updates report: the triggers in
// drizzle/0001_sync_with_prod.sql (and drizzle/<nr>_campaign_transfers.sql
// for the offers to hand a campaign over, drizzle/<nr>_shop_stock.sql for the
// shop's stock and haggles) notify "campaign X changed in table
// T" for these. Read by the server's hub and by the page's hook, so both name the
// same tables.

export const CHANGE_TABLES = ["game_sessions", "characters", "campaign_players", "campaign_items", "campaign_bans", "campaigns", "campaign_transfers", "campaign_shop_stock", "campaign_shop_haggles"] as const;
export type ChangeTable = (typeof CHANGE_TABLES)[number];

/** A change to these can end someone's right to follow the campaign, so the stream asks again. */
export const MEMBERSHIP_TABLES = ["campaign_players", "campaign_bans", "campaigns"] as const satisfies readonly ChangeTable[];

/**
 * Each table's version for one campaign: it changes whenever a row of
 * the campaign in that table is added, changed or removed, and says nothing
 * else about the rows. The stream sends them in "ready" and with each change.
 */
export type CampaignVersions = Record<ChangeTable, string>;

export function isChangeTable(value: unknown): value is ChangeTable {
  return (CHANGE_TABLES as readonly unknown[]).includes(value);
}

export function isMembershipTable(table: ChangeTable): boolean {
  return (MEMBERSHIP_TABLES as readonly ChangeTable[]).includes(table);
}
