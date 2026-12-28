import { test } from "node:test";
import assert from "node:assert/strict";
import { DM_EQUIPMENT_FIELDS, buildEquipment, weaponAbility } from "./equipment-input.js";
import { normalizeEquipment } from "./session-content.js";
import { equipmentSchema } from "./session/schemas.js";

// DM weapons carry the attribute whose modifier the app adds to ATK.
const bases: Record<string, string> = { "Base Sword": "Might", "Base Rapier": "Might/Grace" };
const lookup = (name: string): string | undefined => bases[name];

const all = {
  name: "Moon Blade",
  rarity: "rare" as const,
  description: "d",
  special_effect: "glows",
  bonuses: ["+1 Might"],
  base_weapon: "Base Sword",
  atk_bonus: "+2",
  ability: "Grace",
  damage: "1d8",
  range: "1",
  break_val: "1",
  advantage: "a",
  base_armor: "b",
  bodypart: "head",
  hp: 3,
  ac: 1,
  disadvantage: "x",
  wear_slot: "Ring",
};

test("the fields the tools write are the contract's DM equipment fields", () => {
  const weapon = buildEquipment({ ...all, type: "weapon" }, lookup);
  const misc = buildEquipment({ ...all, type: "misc" }, lookup);
  assert.ok(weapon.ok && misc.ok);
  const written = new Set([...Object.keys(weapon.equipment), ...Object.keys(misc.equipment)]);
  assert.deepEqual([...written].sort(), [...DM_EQUIPMENT_FIELDS].sort());
});

test("a weapon's ability is the one given, else its base weapon's", () => {
  assert.equal(weaponAbility("weapon", "Grace", "Base Sword", lookup), "Grace");
  assert.equal(weaponAbility("weapon", undefined, "Base Rapier", lookup), "Might/Grace");
  assert.equal(weaponAbility("weapon", undefined, "Homemade", lookup), undefined);
  assert.equal(weaponAbility("weapon", undefined, undefined, lookup), undefined);
});

test('"" is an explicit none, also with a base weapon, and other types have none', () => {
  assert.equal(weaponAbility("weapon", "", "Base Sword", lookup), undefined);
  assert.equal(weaponAbility("weapon", "  ", "Base Sword", lookup), undefined);
  assert.equal(weaponAbility("armor", "Grace", "Base Sword", lookup), undefined);
});

test("give/stash equipment defaults the ability from the base weapon", () => {
  const built = buildEquipment({ name: "Moon Blade", type: "weapon", base_weapon: "Base Sword", atk_bonus: "+2" }, lookup);
  assert.ok(built.ok);
  assert.equal(built.equipment.ability, "Might");
  const none = buildEquipment({ name: "Moon Blade", type: "weapon", base_weapon: "Base Sword", ability: "" }, lookup);
  assert.ok(none.ok);
  assert.equal("ability" in none.equipment, false);
});

test("session equipment keeps the ability and defaults it from the base weapon", () => {
  const parsed = equipmentSchema.parse({ name: "Moon Blade", type: "weapon", baseWeapon: "Base Rapier" });
  const out = normalizeEquipment(parsed, lookup);
  assert.ok(out.ok);
  assert.equal(out.value.ability, "Might/Grace");
  const given = normalizeEquipment(equipmentSchema.parse({ name: "Moon Blade", type: "weapon", ability: "Grace" }), lookup);
  assert.ok(given.ok);
  assert.equal(given.value.ability, "Grace");
  const none = normalizeEquipment(equipmentSchema.parse({ name: "Moon Blade", type: "weapon", baseWeapon: "Base Sword", ability: "" }), lookup);
  assert.ok(none.ok);
  assert.equal("ability" in none.value, false);
});
