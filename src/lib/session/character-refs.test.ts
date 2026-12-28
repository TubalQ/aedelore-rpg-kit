import { describe, expect, it } from "vitest";
import { currentNames, linkRefs, linkSessionCharacters, withCurrentNames, type CampaignRoster } from "./character-refs";
import { SessionDataSchema, isVisibleTo } from "@/lib/schemas/session";
import { filterSessionForPlayer } from "./player-view";

// The ids behind visibleTo/givenTo names, written on save and shown
// as current names on read.

const live = [
  { id: 1, name: "Aria" },
  { id: 2, name: "Bo" },
];
const roster: CampaignRoster = { live, names: new Map([[1, "Aria"], [2, "Bo"], [3, "Old Cid"]]) };

describe("linkRefs", () => {
  it("gives a name without an id the live character with exactly that name", () => {
    expect(linkRefs(["Aria", "Bo"], [], live)).toEqual(live);
  });

  it("keeps an id already stored with a name, also when another character has the name now", () => {
    expect(linkRefs(["Aria"], [{ id: 9, name: "Aria" }], live)).toEqual([{ id: 9, name: "Aria" }]);
  });

  it("drops an id whose name left the list", () => {
    expect(linkRefs(["Bo"], [{ id: 1, name: "Aria" }], live)).toEqual([{ id: 2, name: "Bo" }]);
  });

  it("leaves a name nobody live has, a miscased one and a reserved one as names", () => {
    expect(linkRefs(["Ghost", "aria", "dm", ""], [], live)).toEqual([]);
  });
});

describe("currentNames", () => {
  it("shows a name with an id as the character's current name", () => {
    const out = currentNames(["Aria", "Ghost"], [{ id: 1, name: "Aria" }], new Map([[1, "Aria the Bold"]]));
    expect(out).toEqual({ names: ["Aria the Bold", "Ghost"], refs: [{ id: 1, name: "Aria the Bold" }], changed: true });
  });

  it("keeps the stored name of a character no longer in the campaign", () => {
    const out = currentNames(["Aria"], [{ id: 1, name: "Aria" }], new Map());
    expect(out.changed).toBe(false);
    expect(out.names).toEqual(["Aria"]);
  });
});

describe("linkSessionCharacters", () => {
  it("links the names of every list in the patch, and leaves other keys alone", () => {
    const patch = {
      hook: "x",
      npcs: SessionDataSchema.shape.npcs.parse([{ name: "Guard", visibleTo: ["Aria"] }]),
      items: SessionDataSchema.shape.items.parse([{ name: "Map", visibleTo: "dm", givenTo: ["Bo", "Ghost"] }]),
    };
    const out = linkSessionCharacters(patch, roster) as { hook: string; npcs: { visibleToRefs: unknown }[]; items: { visibleToRefs: unknown; givenToRefs: unknown }[] };
    expect(out.hook).toBe("x");
    expect(out.npcs[0].visibleToRefs).toEqual([{ id: 1, name: "Aria" }]);
    expect(out.items[0].visibleToRefs).toEqual([]);
    expect(out.items[0].givenToRefs).toEqual([{ id: 2, name: "Bo" }]);
  });

  it("keeps who a hidden entry was shared with, and no player sees it until it is shown again", () => {
    const patch = {
      npcs: SessionDataSchema.shape.npcs.parse([{ name: "Spy", status: "used", visibleTo: "dm", visibleToRefs: [{ id: 1, name: "Aria" }] }]),
    };
    const out = linkSessionCharacters(patch, roster) as { npcs: { visibleToRefs: unknown }[] };
    expect(out.npcs[0].visibleToRefs).toEqual([{ id: 1, name: "Aria" }]);
    const shown = filterSessionForPlayer(out, { id: 1, name: "Aria" }, "started") as { npcs: unknown[] };
    expect(shown.npcs).toEqual([]);
  });

  it("keeps who an entry shown to everyone was shared with before, and every player sees it", () => {
    const patch = {
      npcs: SessionDataSchema.shape.npcs.parse([{ name: "Spy", status: "used", visibleTo: "all", visibleToRefs: [{ id: 1, name: "Aria" }] }]),
    };
    const out = linkSessionCharacters(patch, roster) as { npcs: { visibleToRefs: unknown }[] };
    expect(out.npcs[0].visibleToRefs).toEqual([{ id: 1, name: "Aria" }]);
    const shown = filterSessionForPlayer(out, { id: 2, name: "Bo" }, "started") as { npcs: unknown[] };
    expect(shown.npcs).toHaveLength(1);
  });

  it("returns a patch without lists as it is", () => {
    const patch = { hook: "x" };
    expect(linkSessionCharacters(patch, roster)).toBe(patch);
  });
});

describe("withCurrentNames", () => {
  it("renames by id in visibleTo and givenTo, and the entry stays visible to the same character", () => {
    const data = SessionDataSchema.parse({
      equipment: [{ name: "Blade", visibleTo: ["Cid"], visibleToRefs: [{ id: 3, name: "Cid" }], givenTo: ["Cid"], givenToRefs: [{ id: 3, name: "Cid" }] }],
    });
    const out = withCurrentNames(data, roster);
    expect(out.equipment[0]).toMatchObject({ visibleTo: ["Old Cid"], givenTo: ["Old Cid"], givenToRefs: [{ id: 3, name: "Old Cid" }] });
    expect(isVisibleTo(out.equipment[0].visibleTo, out.equipment[0].visibleToRefs, { id: 3, name: "Old Cid" })).toBe(true);
  });

  it("leaves data without ids untouched", () => {
    const data = SessionDataSchema.parse({ npcs: [{ name: "Guard", visibleTo: ["Aria"] }] });
    expect(withCurrentNames(data, roster).npcs[0]).toEqual(data.npcs[0]);
  });
});
