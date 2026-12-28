import { NextResponse } from "next/server";
import { withApi } from "@/lib/api/route-helpers";
import { EQUIPMENT_TYPES, LOCK_STEPS, RARITIES } from "@/lib/schemas/character";
import {
  CONTENT_KINDS,
  DEFAULT_DM_NOTE_CATEGORY,
  DM_NOTE_CATEGORIES,
  ENCOUNTER_STATUSES,
  ENEMY_STATUSES,
  NPC_STATUSES,
} from "@/lib/schemas/session";
import { LINKABLE_TYPES, TIMES_OF_DAY } from "@/lib/domain/time";
import { STASH_KINDS, StashEnemySchema, StashEquipmentSchema } from "@/lib/schemas/stash";
import { CreatureSchema, voidStage } from "@/lib/schemas/system-data";
import { MCP_GAME_TABLES } from "@/lib/wiki/game-tables";
import { REST_KINDS } from "@/lib/domain/rest";

// The enum lists the app's schemas accept, served publicly (no data, just the
// contract). The MCP server is built separately (own package and image) and keeps
// copies of these lists for its tool inputs; it compares them with this
// endpoint on every game-data refresh and reports drift in its /health.
export const dynamic = "force-dynamic";

const CONTRACTS = {
  equipmentTypes: EQUIPMENT_TYPES,
  rarities: RARITIES,
  lockSteps: LOCK_STEPS,
  encounterStatuses: ENCOUNTER_STATUSES,
  enemyStatuses: ENEMY_STATUSES,
  npcStatuses: NPC_STATUSES,
  dmNoteCategories: DM_NOTE_CATEGORIES,
  defaultDmNoteCategory: DEFAULT_DM_NOTE_CATEGORY,
  timesOfDay: TIMES_OF_DAY,
  linkableTypes: LINKABLE_TYPES,
  contentKinds: CONTENT_KINDS,
  // The fields of a piece of DM equipment (the MCP's give/stash tools write them).
  dmEquipmentFields: Object.keys(StashEquipmentSchema.shape),
  // The fields of a Void corruption stage (the MCP reads them from /api/game-data).
  voidStageFields: Object.keys(voidStage.shape),
  // What the campaign stash holds (the MCP's stash tools and NPC linking).
  stashKinds: STASH_KINDS,
  // The fields of an enemy template (the MCP's stash add_enemy and encounter add_from_stash).
  enemyTemplateFields: Object.keys(StashEnemySchema.shape),
  // The fields of a creature in /api/game-data (the MCP's creature lookup reads them).
  creatureFields: Object.keys(CreatureSchema.shape),
  // The wiki game tables the MCP fills itself in read_wiki_page and get_rules;
  // the public wiki API serves the others as HTML tables (fill-game-tables.ts).
  gameTables: MCP_GAME_TABLES,
  // The rests a character takes (the MCP's rest tool sends one of them).
  restKinds: REST_KINDS,
} as const;

export const GET = withApi(async (): Promise<NextResponse> => NextResponse.json(CONTRACTS));
