import { test } from "node:test";
import assert from "node:assert/strict";
import { armorBodyPart, equippedWeaponMessage, wearItem } from "./equipment.js";

const PARTS = ["head", "shoulders", "chest", "hands", "legs", "feet"];
const cap = { name: "Leather Cap", bodypart: "head" };

// Armor goes on its own body part only.
test("armor defaults to its own body part", () => {
  assert.deepEqual(armorBodyPart(cap, undefined, PARTS), { part: "head" });
  assert.deepEqual(armorBodyPart(cap, "Head", PARTS), { part: "head" });
});

test("armor on another body part is refused", () => {
  const out = armorBodyPart(cap, "chest", PARTS);
  assert.ok("error" in out);
  assert.match(out.error, /worn on head/);
});

test("an unknown body part is reported as such", () => {
  assert.deepEqual(armorBodyPart(cap, "tail", PARTS), { error: "unknown part", part: "tail" });
});

// Misc DM equipment is put on and taken off
// through MCP with the same limit per sort as the sheet's wear button.
const SLOTS = [
  { name: "necklace", limit: 1 },
  { name: "ring", limit: 2 },
];
const dmEquipment = [
  { name: "Ring A", type: "misc", wearSlot: "ring", stashId: 11 },
  { name: "Ring B", type: "misc", wearSlot: "ring" },
  { name: "Ring C", type: "misc", wearSlot: "ring" },
  { name: "Amulet", type: "misc", wearSlot: "necklace" },
  { name: "Old Sword", type: "weapon" },
];

function ok(out: ReturnType<typeof wearItem>): { worn: { name: string; stashId?: number }[]; message: string } {
  if ("error" in out) assert.fail(out.error);
  return out;
}

test("wearing a ring adds it with its stash id and says what is worn per sort", () => {
  const out = ok(wearItem({ dmEquipment, wornItems: [] }, "wear", "Ring A", SLOTS));
  assert.deepEqual(out.worn, [{ name: "Ring A", stashId: 11 }]);
  assert.match(out.message, /Now wearing Ring A \(ring\)/);
  assert.match(out.message, /Worn now: necklace 0\/1, ring 1\/2 \(Ring A\)\./);
});

test("the third ring is refused while two are worn, and goes on after one is taken off", () => {
  const two = [{ name: "Ring A", stashId: 11 }, { name: "Ring B" }];
  const full = wearItem({ dmEquipment, wornItems: two }, "wear", "Ring C", SLOTS);
  assert.ok("error" in full);
  assert.match(full.error, /ring limit is reached \(2\/2\): take one off first\. Worn now: necklace 0\/1, ring 2\/2 \(Ring A, Ring B\)/);

  const off = ok(wearItem({ dmEquipment, wornItems: two }, "take_off", "Ring A", SLOTS));
  assert.deepEqual(off.worn, [{ name: "Ring B" }]);
  assert.match(off.message, /Took off Ring A\. Worn now: necklace 0\/1, ring 1\/2 \(Ring B\)/);
  assert.deepEqual(ok(wearItem({ dmEquipment, wornItems: off.worn }, "wear", "Ring C", SLOTS)).worn, [{ name: "Ring B" }, { name: "Ring C" }]);
});

// The player's sheet shows the piece's name framed as the DM's words; a name
// copied with the frame is the piece inside it.
test("a name copied with its dm-text frame wears that piece", () => {
  const out = ok(wearItem({ dmEquipment, wornItems: [] }, "wear", '<<dm-text field="dmEquipment.name">>Ring A<</dm-text>>', SLOTS));
  assert.deepEqual(out.worn, [{ name: "Ring A", stashId: 11 }]);
});

test("another sort has its own limit", () => {
  const two = [{ name: "Ring A", stashId: 11 }, { name: "Ring B" }];
  assert.deepEqual(ok(wearItem({ dmEquipment, wornItems: two }, "wear", "Amulet", SLOTS)).worn.at(-1), { name: "Amulet" });
});

test("a weapon, something not held, or a piece already worn or not worn is refused", () => {
  const weapon = wearItem({ dmEquipment }, "wear", "Old Sword", SLOTS);
  assert.ok("error" in weapon);
  assert.match(weapon.error, /is a weapon: only misc DM equipment/);
  // The sorts come from the game data, never a fixed list.
  assert.match(weapon.error, new RegExp(`sorts: ${SLOTS.map((x) => x.name).join(", ")}`));
  const renamed = wearItem({ dmEquipment }, "wear", "Old Sword", [{ name: "crown", limit: 1 }]);
  assert.ok("error" in renamed);
  assert.match(renamed.error, /sorts: crown\)/);
  assert.doesNotMatch(renamed.error, /necklace|trinket/);

  const none = wearItem({ dmEquipment }, "wear", "Crown", SLOTS);
  assert.ok("error" in none);
  assert.match(none.error, /no DM equipment named "Crown"\. Misc DM equipment it holds: Ring A, Ring B, Ring C, Amulet\./);

  const again = wearItem({ dmEquipment, wornItems: [{ name: "Amulet" }] }, "wear", "Amulet", SLOTS);
  assert.ok("error" in again);
  assert.match(again.error, /Amulet is already worn/);

  const notOn = wearItem({ dmEquipment, wornItems: [] }, "take_off", "Ring B", SLOTS);
  assert.ok("error" in notOn);
  assert.match(notOn.error, /Ring B is not worn/);
});

test("two pieces with the same name are worn one each", () => {
  const twins = [{ name: "Ring", type: "misc", wearSlot: "ring" }, { name: "Ring", type: "misc", wearSlot: "ring" }];
  const first = ok(wearItem({ dmEquipment: twins }, "wear", "Ring", SLOTS));
  const second = ok(wearItem({ dmEquipment: twins, wornItems: first.worn }, "wear", "Ring", SLOTS));
  assert.deepEqual(second.worn, [{ name: "Ring" }, { name: "Ring" }]);
  assert.match(second.message, /ring 2\/2 \(Ring, Ring\)/);
});

test("the name may carry the DM copy suffix", () => {
  assert.deepEqual(ok(wearItem({ dmEquipment }, "wear", "Ring B (DM)", SLOTS)).worn, [{ name: "Ring B" }]);
});

test("the answer of equip_weapon has one space before the weapon's values, and none when it has no values", () => {
  assert.equal(
    equippedWeaponMessage("Dagger", 1, 1, { bonus: "+1", damage: "1d6", range: "", break: 0 }),
    "Equipped Dagger in slot 1 (ATK:+1 DMG:1d6 BRK:0)",
  );
  assert.equal(
    equippedWeaponMessage("Dagger", 3, 2, { bonus: "+1", damage: "1d6" }),
    "Equipped Dagger in slot 2 (slot 3 was past the last weapon) (ATK:+1 DMG:1d6)",
  );
  assert.equal(equippedWeaponMessage("Stick", 1, 1, { bonus: "", damage: " " }), "Equipped Stick in slot 1");
});
