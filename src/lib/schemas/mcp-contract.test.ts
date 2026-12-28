import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { STASH_KINDS, StashEnemySchema, StashEquipmentSchema } from "./stash";
import { LOCALES } from "./preferences";
import { REST_KINDS } from "@/lib/domain/rest";
import { SHOP_PRICE_TEXT_MAX } from "./shop";
import { API_ERRORS } from "@/lib/api/error-codes";
import { CODE_HINTS } from "../../../mcp/src/tools/error-hints";
import { CreatureSchema, voidStage } from "./system-data";
import { MCP_GAME_TABLES, PLACEHOLDER } from "@/lib/wiki/game-tables";
import { CONTAINERS } from "@/lib/wiki/creature-stats";

// /api/contracts serves dmEquipmentFields as Object.keys(StashEquipmentSchema.shape),
// and the MCP compares it, order included, with its own DM_EQUIPMENT_FIELDS
// (it is a separate package and cannot import the app's schema). A
// field added on one side only would show as contractDrift in the MCP's
// /health after deploy; this catches it before.

function mcpDmEquipmentFields(): string[] {
  const source = readFileSync(resolve(__dirname, "../../../mcp/src/tools/equipment-input.ts"), "utf8");
  const list = source.match(/export const DM_EQUIPMENT_FIELDS = \[([^\]]*)\] as const;/);
  if (!list) throw new Error("DM_EQUIPMENT_FIELDS not found in the MCP's equipment-input.ts");
  return [...list[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

// /api/contracts serves creatureFields as Object.keys(CreatureSchema.shape); the
// MCP's creature lookup keeps its own CREATURE_FIELDS and reads those fields of
// /api/game-data.
function mcpCreatureFields(): string[] {
  const source = readFileSync(resolve(__dirname, "../../../mcp/src/game-data/creatures.ts"), "utf8");
  const list = source.match(/export const CREATURE_FIELDS = \[([^\]]*)\] as const;/);
  if (!list) throw new Error("CREATURE_FIELDS not found in the MCP's game-data/creatures.ts");
  return [...list[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

describe("MCP contract: creature fields", () => {
  it("the MCP reads the same creature fields as the app serves, in the same order", () => {
    expect(mcpCreatureFields()).toEqual(Object.keys(CreatureSchema.shape));
  });
});

describe("MCP contract: DM equipment fields", () => {
  it("the MCP knows the same DM equipment fields as the app, in the same order", () => {
    expect(mcpDmEquipmentFields()).toEqual(Object.keys(StashEquipmentSchema.shape));
  });
});

// The same for the fields of a Void corruption stage (voidStageFields).
function mcpVoidStageFields(): string[] {
  const source = readFileSync(resolve(__dirname, "../../../mcp/src/game-data/types.ts"), "utf8");
  const list = source.match(/export const VOID_STAGE_FIELDS = \[([^\]]*)\] as const/);
  if (!list) throw new Error("VOID_STAGE_FIELDS not found in the MCP's game-data/types.ts");
  return [...list[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

describe("MCP contract: Void corruption stage fields", () => {
  it("the MCP knows the same stage fields as the app, in the same order", () => {
    expect(mcpVoidStageFields()).toEqual(Object.keys(voidStage.shape));
  });
});

// /api/contracts serves stashKinds as STASH_KINDS; the MCP's copy is in its contracts.ts.
function mcpStashKinds(): string[] {
  const source = readFileSync(resolve(__dirname, "../../../mcp/src/game-data/contracts.ts"), "utf8");
  const list = source.match(/export const STASH_KINDS = \[([^\]]*)\] as const;/);
  if (!list) throw new Error("STASH_KINDS not found in the MCP's game-data/contracts.ts");
  return [...list[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

describe("MCP contract: stash kinds", () => {
  it("the MCP knows the same stash kinds as the app, in the same order", () => {
    expect(mcpStashKinds()).toEqual([...STASH_KINDS]);
  });
});

// /api/contracts serves restKinds as REST_KINDS; the MCP's rest tool takes the same kinds.
function mcpRestKinds(): string[] {
  const source = readFileSync(resolve(__dirname, "../../../mcp/src/game-data/contracts.ts"), "utf8");
  const list = source.match(/export const REST_KINDS = \[([^\]]*)\] as const;/);
  if (!list) throw new Error("REST_KINDS not found in the MCP's game-data/contracts.ts");
  return [...list[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

// The MCP's hints are keyed by the app's error codes: a hint for a code the
// app does not have is never shown, and the shop's codes a player's AI meets
// each have one.
describe("MCP contract: error hints", () => {
  it("every hint is for an error code the app has", () => {
    expect(Object.keys(CODE_HINTS).filter((code) => !(code in API_ERRORS))).toEqual([]);
  });

  it("the custom shop's refusals have hints", () => {
    for (const code of ["shopOutOfStock", "shopAlreadyHeld", "shopPriceInvalid", "shopNeedsPrice", "shopItemUnavailable"]) expect(CODE_HINTS[code], code).toBeTruthy();
  });

  it("the living shop's refusals have hints", () => {
    for (const code of ["shopOutOfStock", "shopAlreadyHaggled", "shopClosed"]) expect(CODE_HINTS[code], code).toBeTruthy();
  });

  it("a drink's refusals and the DM's counts in a campaign have hints", () => {
    for (const code of ["potionUnknown", "potionNoneLeft", "potionDown", "potionTransformed", "dmOnlyInCampaign"]) expect(CODE_HINTS[code], code).toBeTruthy();
  });

  it("a retired class or religion has a hint", () => {
    for (const code of ["retiredClass", "retiredReligion"]) expect(CODE_HINTS[code], code).toBeTruthy();
  });
});

// The MCP's shop set_item refuses a price the app's StashShopSchema would
// refuse for its length, so the AI gets the MCP's own answer and not a 400.
describe("MCP contract: shop price text", () => {
  it("the MCP caps a stash item's price text where the app does", () => {
    const source = readFileSync(resolve(__dirname, "../../../mcp/src/game-data/contracts.ts"), "utf8");
    const max = source.match(/export const SHOP_PRICE_TEXT_MAX = (\d+);/);
    if (!max) throw new Error("SHOP_PRICE_TEXT_MAX not found in the MCP's game-data/contracts.ts");
    expect(Number(max[1])).toBe(SHOP_PRICE_TEXT_MAX);
  });
});

describe("MCP contract: rest kinds", () => {
  it("the MCP knows the same rest kinds as the app, in the same order", () => {
    expect(mcpRestKinds()).toEqual([...REST_KINDS]);
  });
});

// The wiki's game tables: /api/contracts serves gameTables, the ones the MCP
// fills itself (it compares them on every game-data load; the public wiki API
// fills the others), and the MCP's wiki-text.ts keeps copies of the
// placeholder pattern and the containers a placeholder must not sit in.
describe("MCP contract: wiki game tables", () => {
  const source = readFileSync(resolve(__dirname, "../../../mcp/src/tools/wiki-text.ts"), "utf8");

  it("the MCP knows the game tables it fills itself, in the same order", () => {
    const list = source.match(/export const GAME_TABLES = \[([^\]]*)\] as const;/);
    if (!list) throw new Error("GAME_TABLES not found in the MCP's tools/wiki-text.ts");
    expect([...list[1].matchAll(/"([^"]+)"/g)].map((m) => m[1])).toEqual([...MCP_GAME_TABLES]);
  });

  it("the MCP finds a placeholder with the same pattern, outside the same containers", () => {
    const pattern = source.match(/export const GAME_TABLE = \/(.+)\/([a-z]*);/);
    if (!pattern) throw new Error("GAME_TABLE not found in the MCP's tools/wiki-text.ts");
    expect({ source: pattern[1], flags: pattern[2] }).toEqual({ source: PLACEHOLDER.source, flags: PLACEHOLDER.flags });
    const containers = source.match(/export const CONTAINERS = \[([^\]]*)\];/);
    if (!containers) throw new Error("CONTAINERS not found in the MCP's tools/wiki-text.ts");
    expect([...containers[1].matchAll(/"([^"]+)"/g)].map((m) => m[1])).toEqual(CONTAINERS);
  });
});

// /api/contracts serves enemyTemplateFields as Object.keys(StashEnemySchema.shape);
// the MCP's copy is ENEMY_TEMPLATE_FIELDS in its session/enemy-template.ts.
function mcpEnemyTemplateFields(): string[] {
  const source = readFileSync(resolve(__dirname, "../../../mcp/src/tools/session/enemy-template.ts"), "utf8");
  const list = source.match(/export const ENEMY_TEMPLATE_FIELDS = \[([^\]]*)\] as const;/);
  if (!list) throw new Error("ENEMY_TEMPLATE_FIELDS not found in the MCP's session/enemy-template.ts");
  return [...list[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

describe("MCP contract: enemy template fields", () => {
  it("the MCP knows the same enemy template fields as the app, in the same order", () => {
    expect(mcpEnemyTemplateFields()).toEqual(Object.keys(StashEnemySchema.shape));
  });
});

describe("MCP contract: the wiki's languages", () => {
  it("read_wiki_page takes every language the app speaks", () => {
    const source = readFileSync(resolve(__dirname, "../../../mcp/src/tools/wiki-text.ts"), "utf8");
    const list = source.match(/export const WIKI_LANGS = \[([^\]]*)\] as const;/);
    if (!list) throw new Error("WIKI_LANGS not found in the MCP's tools/wiki-text.ts");
    expect([...list[1].matchAll(/"([^"]+)"/g)].map((m) => m[1])).toEqual([...LOCALES]);
  });
});
