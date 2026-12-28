import { describe, expect, it } from "vitest";
import { VISIBLE_TO_DM } from "./session";
import {
  STASH_KINDS,
  STASH_KIND_TABLE,
  STASH_SESSION_KEYS,
  StashContentSchema,
  STASH_ENEMY_KEYS,
  DEFAULT_PLACEMENT_VISIBILITY,
  isPlaceableKind,
  isStashKind,
} from "./stash";

// The kind table holds what differs between the stash kinds, so the code asks
// it instead of testing kind names.

describe("stash kind table", () => {
  it("has one row per kind, each placed kind with its own session list", () => {
    expect(Object.keys(STASH_KIND_TABLE).sort()).toEqual([...STASH_KINDS].sort());
    const placed = STASH_KINDS.filter(isPlaceableKind);
    expect(new Set(STASH_SESSION_KEYS).size).toBe(placed.length);
    expect(STASH_SESSION_KEYS).toEqual(placed.map((k) => STASH_KIND_TABLE[k].sessionKey));
  });

  it("never places or hands out an enemy template, and copies it as often as asked", () => {
    expect(STASH_KIND_TABLE.enemy.sessionKey).toBeNull();
    expect(isPlaceableKind("enemy")).toBe(false);
    expect(STASH_KIND_TABLE.enemy.giveable).toBe(false);
    expect(STASH_KIND_TABLE.enemy.repeatable).toBe(true);
    expect(STASH_KIND_TABLE.enemy.limitGroup).toBe(STASH_KIND_TABLE.quest.limitGroup);
  });

  it("keeps an enemy template to an enemy's fields without HP, status and source", () => {
    const enemy = STASH_KIND_TABLE.enemy.inputSchema.parse({ name: "Sentry", maxHp: 12, hp: 3, status: "fled", templateId: 2, atkBonus: "+3" });
    expect(enemy).toEqual({ name: "Sentry", maxHp: 12, role: "", disposition: "", armor: "", weapon: "", atkBonus: "+3", dmg: "", notes: "" });
    expect(STASH_ENEMY_KEYS).not.toContain("hp");
    expect(STASH_ENEMY_KEYS).not.toContain("templateId");
  });

  it("refuses an enemy template whose fields have another type, where reads stay tolerant", () => {
    for (const bad of [{ name: "Sentry", maxHp: "12" }, { name: "Sentry", maxHp: -1 }, { name: "Sentry", atkBonus: 3 }, { name: "" }]) {
      expect(StashContentSchema.safeParse({ kind: "enemy", data: bad }).success).toBe(false);
    }
    expect(STASH_KIND_TABLE.enemy.contentSchema.parse({ name: "Sentry", maxHp: "12", atkBonus: 3 })).toMatchObject({ maxHp: 12, atkBonus: "3" });
  });

  it("places every kind hidden from the players until the DM shares it", () => {
    expect(DEFAULT_PLACEMENT_VISIBILITY).toBe(VISIBLE_TO_DM);
  });

  it("lets items and equipment be handed to a character, never an NPC", () => {
    expect(STASH_KIND_TABLE.quest.giveable).toBe(true);
    expect(STASH_KIND_TABLE.equipment.giveable).toBe(true);
    expect(STASH_KIND_TABLE.npc.giveable).toBe(false);
  });

  it("places an NPC in the session's npc list", () => {
    expect(STASH_KIND_TABLE.npc.sessionKey).toBe("npcs");
  });

  it("keeps an NPC's shared content to name, role and description", () => {
    const npc = STASH_KIND_TABLE.npc.inputSchema.parse({ name: "Ferryman", role: "Guide", disposition: "friendly", plannedLocation: "Quay" });
    expect(npc).toEqual({ name: "Ferryman", role: "Guide", description: "" });
    expect(StashContentSchema.safeParse({ kind: "npc", data: { name: "" } }).success).toBe(false);
  });

  it("refuses an NPC whose role or description is not text, where reads stay tolerant", () => {
    const bad = { name: "Oda", role: 42, description: { x: 1 } };
    expect(StashContentSchema.safeParse({ kind: "npc", data: bad }).success).toBe(false);
    expect(STASH_KIND_TABLE.npc.inputSchema.safeParse({ name: "Oda", role: 42 }).success).toBe(false);
    expect(STASH_KIND_TABLE.npc.contentSchema.parse(bad)).toEqual({ name: "Oda", role: "42", description: "" });
  });

  it("knows its kinds and no others", () => {
    for (const kind of STASH_KINDS) expect(isStashKind(kind)).toBe(true);
    expect(isStashKind("scroll")).toBe(false);
  });

  it("validates a new entry with the schema of its kind", () => {
    for (const kind of STASH_KINDS) {
      const data = STASH_KIND_TABLE[kind].inputSchema.parse({ name: "Lantern", type: "misc" });
      expect(StashContentSchema.safeParse({ kind, data }).success).toBe(true);
    }
    expect(StashContentSchema.safeParse({ kind: "quest", data: { name: "" } }).success).toBe(false);
  });
});
