import { describe, expect, it } from "vitest";
import { CharacterDataSchema, LOCK_STEPS, POTION_COUNT_MAX } from "./character";
import {
  CAPPED_BY,
  CHARACTER_KEY_POLICY,
  DM_ENDPOINT_KEYS,
  DM_HELD_KEYS,
  DM_IN_CAMPAIGN_KEYS,
  DM_OWNED_KEYS,
  ENTRY_BOUNDS,
  KEPT_TOGETHER,
  MAX_ITEMS,
  NOT_ON_A_NEW_SHEET,
  PER_KEY_MAPS,
  keysLockedBy,
} from "./character-policy";

// The lists below are the ones the save path had written by hand before the
// key policy: the derived ones must equal them, so moving to the
// policy changes no behaviour. A change here is a change of behaviour.

describe("the key policy covers CharacterData", () => {
  it("has a policy for every key of CharacterDataSchema, and no other", () => {
    // The `satisfies Record<keyof CharacterData, KeyPolicy>` makes a missing
    // or extra key a compile error; this is its runtime mirror.
    expect(Object.keys(CHARACTER_KEY_POLICY).sort()).toEqual(Object.keys(CharacterDataSchema.shape).sort());
  });

  it("parses every number key as a number and every per-key map as a map", () => {
    for (const [key, policy] of Object.entries(CHARACTER_KEY_POLICY)) {
      if (!("merge" in policy)) continue;
      const schema = CharacterDataSchema.shape[key as keyof typeof CharacterDataSchema.shape];
      if (policy.merge === "number") expect(schema.parse("7"), key).toBe(7);
      if (policy.merge === "perKey") expect(schema.parse({ a: 2 }), key).toEqual({ a: 2 });
    }
  });
});

describe("the derived key lists equal the hand-written ones", () => {
  it("names who writes what", () => {
    expect(DM_OWNED_KEYS).toEqual(["dmEquipment"]);
    // The deprecated v1 maxima are among them: nothing writes them any more.
    expect(DM_ENDPOINT_KEYS).toEqual(["maxWillpower", "maxWeakened", "voidCorruption", "stealing", "longRestReleasedIn", "startingGoldOwed"]);
    expect(DM_HELD_KEYS).toEqual(["questItems", "questItemsArchived"]);
    expect(DM_IN_CAMPAIGN_KEYS).toEqual(["worthiness", "potions"]);
    expect([...NOT_ON_A_NEW_SHEET].sort()).toEqual(
      ["dmEquipment", "maxWillpower", "maxWeakened", "voidCorruption", "stealing", "longRestReleasedIn", "startingGoldOwed", "questItems", "questItemsArchived"].sort(),
    );
  });

  it("merges attributes and skills per stat and potions per potion, and nothing else", () => {
    expect(PER_KEY_MAPS).toEqual(["attributes", "skills", "potions"]);
    expect(ENTRY_BOUNDS).toEqual({ attributes: { min: 0 }, skills: { min: 0 }, potions: { min: 0, max: POTION_COUNT_MAX, cap: "potion" } });
  });

  it("keeps the same groups together, in the same order and with the same `when`", () => {
    expect(KEPT_TOGETHER).toEqual([
      { keys: ["questItems", "questItemsArchived"] },
      { keys: ["transformState", "hp", "maxHp", "equippedWeapons"], when: "transformState" },
      { keys: ["inventory", "equippedWeapons", "equippedArmor", "equippedShield"], when: "inventory" },
      // A new race or class and its starting gear.
      { keys: ["class", "race", "equippedWeapons", "equippedArmor", "equippedShield", "inventory", "transformState"], when: "class" },
      { keys: ["race", "class", "equippedWeapons", "equippedArmor", "equippedShield", "inventory", "transformState"], when: "race" },
    ]);
  });

  it("puts every group's `when` key in its group", () => {
    for (const { keys, when } of KEPT_TOGETHER) {
      if (when !== undefined) expect(keys).toContain(when);
    }
  });

  it("caps HP and arcana at their max", () => {
    expect(CAPPED_BY).toEqual({ hp: "maxHp", arcana: "maxArcana" });
  });

  it("holds the weapons to the weapon slots", () => {
    expect(MAX_ITEMS).toEqual([["equippedWeapons", "weaponSlots"]]);
  });

  it("locks the same keys with each step", () => {
    expect(keysLockedBy("raceClass")).toEqual(["race", "class", "religion"]);
    expect(keysLockedBy("attributes")).toEqual(["attributes", "skills"]);
    expect(keysLockedBy("abilities")).toEqual(["spells"]);
    expect(LOCK_STEPS.flatMap((step) => keysLockedBy(step))).toHaveLength(6);
  });
});
