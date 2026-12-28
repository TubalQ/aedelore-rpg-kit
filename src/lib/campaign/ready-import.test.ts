import { describe, expect, it } from "vitest";
import { clearCharacterRefs, remapSessionData, toPlannedSession } from "./ready-import";

const ids = new Map([
  [10, 110],
  [11, 111],
  [20, 120],
]);

describe("remapSessionData", () => {
  it("points every placement at the copy of its stash entry", () => {
    const out = remapSessionData(
      {
        npcs: [{ name: "Mira", stashId: 10 }],
        items: [{ name: "Nyckel", stashId: 11 }],
        equipment: [{ name: "Svärd", stashId: 99 }],
        places: [{ name: "Borgen", stashId: 20 }, { name: "Utan" }],
      },
      ids,
    );
    expect(out.npcs).toEqual([{ name: "Mira", stashId: 110 }]);
    expect(out.items).toEqual([{ name: "Nyckel", stashId: 111 }]);
    // An entry with no copy reads as a dangling id does: null.
    expect(out.equipment).toEqual([{ name: "Svärd", stashId: null }]);
    expect(out.places).toEqual([{ name: "Borgen", stashId: 120 }, { name: "Utan" }]);
  });

  it("remaps an enemy's template and the place refs", () => {
    const out = remapSessionData(
      {
        encounters: [{ name: "Vargar", location: "Borgen", locationRef: { id: 20, name: "Borgen" }, enemies: [{ name: "Varg", templateId: 11 }] }],
        readAloud: [
          { title: "A", linkedType: "place", linkedTo: "Borgen", linkedRef: { id: 20, name: "Borgen" } },
          { title: "B", linkedType: "npc", linkedTo: "Mira", linkedRef: { id: 20, name: "Borgen" } },
        ],
        npcs: [{ name: "Mira", plannedLocation: "X", plannedLocationRef: { id: 5, name: "X" } }],
      },
      ids,
    );
    expect(out.encounters).toEqual([
      { name: "Vargar", location: "Borgen", locationRef: { id: 120, name: "Borgen" }, enemies: [{ name: "Varg", templateId: 111 }] },
    ]);
    const reads = out.readAloud as Array<Record<string, unknown>>;
    expect(reads[0].linkedRef).toEqual({ id: 120, name: "Borgen" });
    // Not a link to a place: left as it is.
    expect(reads[1].linkedRef).toEqual({ id: 20, name: "Borgen" });
    expect((out.npcs as Array<Record<string, unknown>>)[0].plannedLocationRef).toBeNull();
  });

  it("keeps keys it does not know and does not change its input", () => {
    const raw = { hook: "Storm", custom: { a: 1 }, npcs: [{ stashId: 10 }] };
    const out = remapSessionData(raw, ids);
    expect(out.hook).toBe("Storm");
    expect(out.custom).toEqual({ a: 1 });
    expect(raw.npcs[0].stashId).toBe(10);
  });
});

describe("clearCharacterRefs", () => {
  it("hands nothing to a character and shares nothing with one", () => {
    const out = clearCharacterRefs({
      items: [{ name: "Nyckel", givenTo: ["Bram"], givenToRefs: [{ id: 1, name: "Bram" }], visibleTo: ["Bram"], visibleToRefs: [{ id: 1, name: "Bram" }] }],
      places: [{ name: "Borgen", visibleTo: "all" }, { name: "Grottan", visibleTo: "dm" }, { name: "Tornet", visibleTo: "Bram" }],
      npcs: [{ name: "Mira", visibleTo: ["all", "Bram"] }, { name: "Ulf", visibleTo: [] }],
      hook: "Storm",
    });
    expect(out.items).toEqual([{ name: "Nyckel", givenTo: [], visibleTo: "dm" }]);
    expect(out.places).toEqual([
      { name: "Borgen", visibleTo: "all" },
      { name: "Grottan", visibleTo: "dm" },
      { name: "Tornet", visibleTo: "dm" },
    ]);
    expect(out.npcs).toEqual([{ name: "Mira", visibleTo: "all" }, { name: "Ulf", visibleTo: [] }]);
    expect(out.hook).toBe("Storm");
  });
});

describe("toPlannedSession", () => {
  it("keeps the planning and drops what happened when it was played", () => {
    const raw = {
      hook: "Storm",
      eventLog: [{ text: "Bram slog vakten", visibleTo: "all" }],
      sessionNotes: { summary: "Det gick bra", wentWell: "a", improve: "b", followUp: "c" },
      dmNotes: [{ text: "Vakten ljuger", category: "plot" }],
      turningPoints: [{ description: "Bron rasar", consequence: "Vägen stängs" }],
      npcs: [{ name: "Mira", status: "used", actualLocation: "Krogen", disposition: "vänlig" }],
      places: [{ name: "Borgen", visited: true, notes: "Mörk" }],
      items: [{ name: "Nyckel", found: true, actualLocation: "Brunnen", plannedLocation: "Källaren" }],
      readAloud: [{ title: "Intro", text: "Det regnar", read: true }],
      encounters: [
        { name: "Bakhåll", status: "completed", enemies: [{ name: "Varg", hp: 0, maxHp: 12, status: "fled" }, { name: "Skugga", hp: 3, status: "captured" }] },
      ],
      custom: { kept: true },
    };
    const out = toPlannedSession(raw);
    expect(out.eventLog).toEqual([]);
    expect(out.sessionNotes).toEqual({ summary: "", wentWell: "", improve: "", followUp: "" });
    expect(out.npcs).toEqual([{ name: "Mira", status: "unused", actualLocation: "", disposition: "vänlig" }]);
    expect(out.places).toEqual([{ name: "Borgen", visited: false, notes: "Mörk" }]);
    expect(out.items).toEqual([{ name: "Nyckel", found: false, actualLocation: "", plannedLocation: "Källaren" }]);
    expect(out.readAloud).toEqual([{ title: "Intro", text: "Det regnar", read: false }]);
    expect(out.encounters).toEqual([
      { name: "Bakhåll", status: "planned", enemies: [{ name: "Varg", hp: 12, maxHp: 12, status: "fighting" }, { name: "Skugga", hp: 3, status: "fighting" }] },
    ]);
    expect(out.hook).toBe("Storm");
    expect(out.dmNotes).toEqual(raw.dmNotes);
    expect(out.turningPoints).toEqual(raw.turningPoints);
    expect(out.custom).toEqual({ kept: true });
    expect(raw.eventLog).toHaveLength(1);
  });

  it("leaves a session without play data as it is", () => {
    expect(toPlannedSession({ hook: "Storm" })).toEqual({ hook: "Storm" });
  });
});
