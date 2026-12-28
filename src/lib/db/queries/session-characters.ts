import { and, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { characters } from "@/lib/db/schema";
import { EMPTY_ROSTER, type CampaignRoster } from "@/lib/session/character-refs";
import type { CharacterHoldings } from "@/lib/session/holders";
import type { CharacterRef } from "@/lib/schemas/session";

type Db = typeof db;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Conn = Db | Tx;

// The characters of a campaign as session visibility needs them
// (lib/session/character-refs.ts): every character in the campaign with its
// current name, trashed ones too, and the live ones that a name without an
// id is looked up among. A character that left the campaign is in neither:
// what was shared with it keeps its id and the name it had.

/** Rosters for several campaigns in one read. Every asked-for campaign gets one. */
export async function getCampaignRosters(campaignIds: number[], conn: Conn = db): Promise<Map<number, CampaignRoster>> {
  const ids = [...new Set(campaignIds)];
  const out = new Map<number, { live: CharacterRef[]; names: Map<number, string> }>();
  if (ids.length === 0) return out;
  for (const id of ids) out.set(id, { live: [], names: new Map() });
  const rows = await conn
    .select({ id: characters.id, campaignId: characters.campaignId, name: characters.name, deletedAt: characters.deletedAt })
    .from(characters)
    .where(inArray(characters.campaignId, ids));
  for (const r of rows) {
    const roster = r.campaignId === null ? undefined : out.get(r.campaignId);
    if (!roster) continue;
    roster.names.set(r.id, r.name);
    if (r.deletedAt === null) roster.live.push({ id: r.id, name: r.name });
  }
  return out;
}

export async function getCampaignRoster(campaignId: number, conn: Conn = db): Promise<CampaignRoster> {
  return (await getCampaignRosters([campaignId], conn)).get(campaignId) ?? EMPTY_ROSTER;
}

/**
 * The live characters of several campaigns with the lists they hold stash
 * entries in (only those lists of their data), for the holders on the session
 * cards (withCurrentHolders). Every asked-for campaign gets a list.
 */
export async function getCampaignHoldings(campaignIds: number[], conn: Conn = db): Promise<Map<number, CharacterHoldings[]>> {
  const ids = [...new Set(campaignIds)];
  const out = new Map<number, CharacterHoldings[]>(ids.map((id) => [id, []]));
  if (ids.length === 0) return out;
  const rows = await conn
    .select({
      id: characters.id,
      campaignId: characters.campaignId,
      name: characters.name,
      questItems: sql<unknown>`${characters.data}->'questItems'`,
      questItemsArchived: sql<unknown>`${characters.data}->'questItemsArchived'`,
      dmEquipment: sql<unknown>`${characters.data}->'dmEquipment'`,
    })
    .from(characters)
    .where(and(inArray(characters.campaignId, ids), isNull(characters.deletedAt)));
  for (const r of rows) {
    const list = r.campaignId === null ? undefined : out.get(r.campaignId);
    list?.push({ id: r.id, name: r.name, data: { questItems: r.questItems, questItemsArchived: r.questItemsArchived, dmEquipment: r.dmEquipment } });
  }
  return out;
}
