import { describe, expect, it } from "vitest";
import { CharacterDataSchema } from "@/lib/schemas/character";
import { computeBonusSources } from "./bonus-calc";
import { checkWornItems, getWearSlots, wornPerSlot, wornPieceIndexes, wornThatCount } from "./wear-slots";

// The sheet marks worn misc items past their sort's limit, and the
// bonus calculation stops at the same item (both count in put-on order).

describe("wornThatCount", () => {
  const ringLimit = getWearSlots().find((s) => s.name === "ring")?.limit ?? 0;

  it("counts each sort up to its limit, in put-on order", () => {
    const rings = Array.from({ length: ringLimit + 1 }, () => ({ wearSlot: "ring" }));
    const out = wornThatCount([...rings, { wearSlot: "necklace" }, { wearSlot: "necklace" }]);
    expect(out.slice(0, ringLimit).every(Boolean)).toBe(true);
    expect(out[ringLimit]).toBe(false);
    expect(out.slice(ringLimit + 1)).toEqual([true, false]);
  });

  it("agrees with the bonuses on which ring gives nothing", () => {
    const names = Array.from({ length: ringLimit + 1 }, (_, n) => `Ring ${n + 1}`);
    const dmEquipment = names.map((name, n) => ({ name, type: "misc", wearSlot: "ring", bonuses: [{ stat: "Strength", value: 10 ** n }] }));
    // Put on in reverse: the last one put on is Ring 1, which gives nothing.
    const wornItems = [...names].reverse().map((name) => ({ name }));
    const counts = wornThatCount(wornItems.map((w) => ({ wearSlot: dmEquipment.find((d) => d.name === w.name)?.wearSlot })));
    const expected = wornItems.reduce((sum, w, k) => (counts[k] ? sum + (dmEquipment.find((d) => d.name === w.name)?.bonuses[0].value ?? 0) : sum), 0);
    const data = CharacterDataSchema.parse({ dmEquipment, wornItems });
    expect(counts[counts.length - 1]).toBe(false);
    expect(computeBonusSources("Strength", 0, data).equipment).toBe(expected);
  });
});

// Wearing through the API (MCP) keeps the same
// limit per sort as the sheet's wear button, checked on the server.
describe("checkWornItems", () => {
  const ringLimit = getWearSlots().find((s) => s.name === "ring")?.limit ?? 0;
  const necklace = getWearSlots().find((s) => s.name === "necklace");
  const rings = Array.from({ length: ringLimit + 1 }, (_, n) => ({ name: `Ring ${n + 1}`, type: "misc", wearSlot: "ring" }));
  const dm = [...rings, { name: "Amulet", type: "misc", wearSlot: "necklace", stashId: 7 }, { name: "Blade", type: "weapon" }];
  const wearing = (n: number) => rings.slice(0, n).map((r) => ({ name: r.name }));
  const kept = (worn: { name: string; stashId?: number }[], dropped = 0) => ({ worn, dropped });

  it("lets a ring on up to the limit, and not past it", () => {
    expect(checkWornItems(dm, wearing(ringLimit - 1), wearing(ringLimit))).toEqual(kept(wearing(ringLimit)));
    expect(checkWornItems(dm, wearing(ringLimit), wearing(ringLimit + 1))).toEqual({
      reason: "wear_slot_full",
      slot: "ring",
      labelSv: getWearSlots().find((s) => s.name === "ring")?.labelSv,
      labelEn: getWearSlots().find((s) => s.name === "ring")?.labelEn,
      limit: ringLimit,
    });
  });

  it("names the full sort in both languages, from the game data", () => {
    if (!necklace) return;
    const torcs = Array.from({ length: necklace.limit + 1 }, (_, n) => ({ name: `Torc ${n}`, type: "misc", wearSlot: "necklace" }));
    const out = checkWornItems(torcs, [], torcs.map((t) => ({ name: t.name })));
    expect(out).toEqual({ reason: "wear_slot_full", slot: "necklace", labelSv: necklace.labelSv, labelEn: necklace.labelEn, limit: necklace.limit });
  });

  it("lets a sort already past its limit stay there, shrink, and other sorts change", () => {
    const over = wearing(ringLimit + 1);
    expect(checkWornItems(dm, over, over.slice(1))).toEqual(kept(over.slice(1)));
    expect(checkWornItems(dm, over, [...over, { name: "Amulet", stashId: 7 }])).toEqual(kept([...over, { name: "Amulet", stashId: 7 }]));
  });

  it("refuses to wear DM equipment that is not misc", () => {
    expect(checkWornItems(dm, [], [{ name: "Blade" }])).toEqual({ reason: "not_wearable", name: "Blade" });
    expect(checkWornItems(dm, [], [{ name: "Blade (DM)" }])).toEqual({ reason: "not_wearable", name: "Blade (DM)" });
  });

  it("drops a reference to something no longer held, old or new, and keeps the rest", () => {
    expect(checkWornItems(dm, [{ name: "Gone" }], [{ name: "Gone" }, { name: "Ring 1" }])).toEqual(kept([{ name: "Ring 1" }], 1));
    expect(checkWornItems(dm, [], [{ name: "Gone" }])).toEqual(kept([], 1));
    // The DM took the amulet back while the save waited.
    expect(checkWornItems(dm.slice(0, -2), [], [{ name: "Amulet", stashId: 7 }])).toEqual(kept([], 1));
    // A second reference to the one Ring 1 is no piece.
    expect(checkWornItems(dm, [{ name: "Ring 1" }], [{ name: "Ring 1" }, { name: "Ring 1" }])).toEqual(kept([{ name: "Ring 1" }], 1));
  });

  it("wears one of two pieces with the same name per reference, as the bonuses count", () => {
    const twins = [
      { name: "Amulet", type: "misc", wearSlot: "necklace" },
      { name: "Amulet", type: "misc", wearSlot: "necklace" },
    ];
    expect(checkWornItems(twins, [], [{ name: "Amulet" }])).toEqual(kept([{ name: "Amulet" }]));
    expect(checkWornItems(twins, [{ name: "Amulet" }], [{ name: "Amulet" }, { name: "Amulet" }])).toMatchObject(
      (necklace?.limit ?? 0) >= 2 ? { dropped: 0 } : { reason: "wear_slot_full", slot: "necklace" },
    );
    // Twin rings and a third: one twin worn, the third fits while the limit has room.
    const ringTwins = [
      { name: "Ring", type: "misc", wearSlot: "ring" },
      { name: "Ring", type: "misc", wearSlot: "ring" },
      { name: "Ring C", type: "misc", wearSlot: "ring" },
    ];
    expect(wornPerSlot(ringTwins, [{ name: "Ring" }, { name: "Ring C" }]).get("ring")).toBe(2);
    if (ringLimit >= 2) expect(checkWornItems(ringTwins, [{ name: "Ring" }], [{ name: "Ring" }, { name: "Ring C" }])).toEqual(kept([{ name: "Ring" }, { name: "Ring C" }]));
  });

  it("counts like the bonuses: one piece per reference, by stash id first, then by name", () => {
    expect(wornPerSlot(dm, [{ name: "Ring 1" }, { name: "Amulet", stashId: 7 }, { name: "Blade" }])).toEqual(
      new Map([["ring", 1], ["necklace", 1]]),
    );
    expect(wornPieceIndexes(dm, [{ name: "Renamed", stashId: 7 }, { name: "Ring 2 (DM)" }, { name: "Ring 2" }])).toEqual([ringLimit + 1, 1, -1]);
    // A name alone finds a piece that has a stash id, as bonus-calc does.
    expect(wornPieceIndexes(dm, [{ name: "Amulet" }])).toEqual([ringLimit + 1]);
  });

  it("agrees with the bonuses on twins with the same name", () => {
    const twins = [
      { name: "Amulet", type: "misc", wearSlot: "ring", bonuses: [{ stat: "Strength", value: 1 }] },
      { name: "Amulet", type: "misc", wearSlot: "ring", bonuses: [{ stat: "Strength", value: 1 }] },
    ];
    const wornItems = [{ name: "Amulet" }, { name: "Amulet" }];
    const data = CharacterDataSchema.parse({ dmEquipment: twins, wornItems });
    const counted = Math.min(wornPerSlot(twins, wornItems).get("ring") ?? 0, ringLimit);
    expect(computeBonusSources("Strength", 0, data).equipment).toBe(counted);
  });
});
