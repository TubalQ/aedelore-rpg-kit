import { describe, expect, it } from "vitest";
import { SessionDataSchema } from "@/lib/schemas/session";
import { keepRecordedHolders, withCurrentHolders, withPlayerHolders, type CharacterHoldings } from "./holders";

// The holders on a session card are the characters that hold its
// stash entry, matched as a take-back matches them.

const characters: CharacterHoldings[] = [
  { id: 1, name: "Aria", data: { questItemsArchived: [{ name: "Map", stashId: 10 }] } },
  { id: 2, name: "Bo", data: { questItems: [{ name: "Map", stashId: 10 }], dmEquipment: [{ name: "Blade" }] } },
  { id: 3, name: "Cid", data: { questItems: "not a list" } },
];

describe("withCurrentHolders", () => {
  it("reads the holders from the characters, those the card named first, then by id", () => {
    const data = SessionDataSchema.parse({ items: [{ name: "Map", stashId: 10, givenTo: ["Bo", "Ghost"], givenToRefs: [{ id: 2, name: "Bo" }, { id: 9, name: "Ghost" }] }] });
    expect(withCurrentHolders(data, characters).items[0]).toMatchObject({
      givenTo: ["Bo", "Aria"],
      givenToRefs: [{ id: 2, name: "Bo" }, { id: 1, name: "Aria" }],
    });
  });

  it("matches a held row without a stash id on its name, and keeps the stored holders of a card without an entry", () => {
    const data = SessionDataSchema.parse({
      equipment: [{ name: "Blade", stashId: 20 }],
      items: [{ name: "Note", stashId: null, givenTo: ["Cid"], givenToRefs: [{ id: 3, name: "Cid" }] }],
    });
    const out = withCurrentHolders(data, characters);
    expect(out.equipment[0].givenToRefs).toEqual([{ id: 2, name: "Bo" }]);
    expect(out.items[0].givenTo).toEqual(["Cid"]);
  });

  it("has no holders when nobody holds the entry", () => {
    const data = SessionDataSchema.parse({ items: [{ name: "Key", stashId: 30, givenTo: ["Aria"], givenToRefs: [{ id: 1, name: "Aria" }] }] });
    expect(withCurrentHolders(data, characters).items[0]).toMatchObject({ givenTo: [], givenToRefs: [] });
  });
});

describe("withPlayerHolders", () => {
  it("reads item holders as for the DM, and keeps only the equipment holders the card names who still hold it", () => {
    const withBlade: CharacterHoldings[] = [
      { id: 1, name: "Aria", data: { dmEquipment: [{ name: "Blade", stashId: 20 }], questItems: [{ name: "Map", stashId: 10 }] } },
      { id: 2, name: "Bo", data: { dmEquipment: [{ name: "Blade", stashId: 20 }] } },
    ];
    const data = SessionDataSchema.parse({
      items: [{ name: "Map", stashId: 10 }],
      equipment: [{ name: "Blade", stashId: 20, givenTo: ["Bo", "Cid"], givenToRefs: [{ id: 2, name: "Bo" }, { id: 3, name: "Cid" }] }],
    });
    const out = withPlayerHolders(data, withBlade);
    expect(out.items[0].givenToRefs).toEqual([{ id: 1, name: "Aria" }]);
    expect(out.equipment[0]).toMatchObject({ givenTo: ["Bo"], givenToRefs: [{ id: 2, name: "Bo" }] });
  });
});

describe("keepRecordedHolders", () => {
  const aria = { givenTo: ["Aria"], givenToRefs: [{ id: 1, name: "Aria" }] };
  const none = { givenTo: [], givenToRefs: [] };
  const stored = SessionDataSchema.parse({ items: [{ name: "Map", stashId: 10, ...none }], equipment: [{ name: "Blade", stashId: 20, ...aria }] });

  it("keeps the stored holders on a card whose holders the writer sent as in its base", () => {
    const base = { items: [{ name: "Map", stashId: 10, ...aria }] };
    const sent = { items: [{ name: "Map", stashId: 10, ...aria, notes: "x" }] };
    expect(keepRecordedHolders(sent, sent, base, stored)).toEqual({ items: [{ name: "Map", stashId: 10, ...none, notes: "x" }] });
  });

  it("writes the holders a writer handed out or took back, and leaves new cards and lists without a base as sent", () => {
    const handed = { items: [{ name: "Map", stashId: 10, ...aria }] };
    expect(keepRecordedHolders(handed, handed, { items: [{ name: "Map", stashId: 10, ...none }] }, stored)).toEqual(handed);
    const taken = { equipment: [{ name: "Blade", stashId: 20, ...none }] };
    expect(keepRecordedHolders(taken, taken, { equipment: [{ name: "Blade", stashId: 20, ...aria }] }, stored)).toEqual(taken);
    const fresh = { items: [{ name: "Key", stashId: 30, ...aria }] };
    expect(keepRecordedHolders(fresh, fresh, { items: [] }, stored)).toEqual(fresh);
    expect(keepRecordedHolders(handed, handed, {}, stored)).toEqual(handed);
  });

  it("decides on what the writer sent, also when the merge took the card from the stored side", () => {
    const base = { items: [{ name: "Map", stashId: 10, ...none }] };
    const merged = { items: [{ name: "Map", stashId: 10, ...aria }] };
    expect(keepRecordedHolders(merged, base, base, stored)).toEqual({ items: [{ name: "Map", stashId: 10, ...none }] });
  });
});
