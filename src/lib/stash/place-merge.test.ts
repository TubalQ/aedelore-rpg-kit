import { describe, expect, it } from "vitest";
import { placeIdsByKey, placedSessionData, planPlaceMerge, type LinkCounts, type PlaceMergeSession } from "./place-merge";

const session = (id: number, changedAt: number, data: Record<string, unknown>, deleted = false): PlaceMergeSession => ({
  id,
  sessionNumber: id,
  title: "",
  deleted,
  changedAt,
  data,
});

describe("planPlaceMerge", () => {
  const sessions = [
    session(1, 100, { places: [{ name: "Kajen", description: "Våt sten", day: "1" }, { name: "Kajen", description: "Våt sten", day: "2" }] }),
    session(2, 300, { places: [{ name: "kajen ", description: "Dimma över vattnet" }, { name: "Tornet" }] }),
    session(3, 900, { places: [{ name: "Kajen", description: "I papperskorgen" }] }, true),
  ];

  it("makes one place per name with the text of the session changed last that is not in the trash, and counts the visits that keep their own text", () => {
    const groups = planPlaceMerge(sessions, []);
    expect(groups.map((g) => [g.key, g.visits.length, g.text, g.keep, g.ownTexts])).toEqual([
      ["kajen", 4, { name: "kajen", description: "Dimma över vattnet" }, null, 3],
      ["tornet", 1, { name: "Tornet", description: "" }, null, 0],
    ]);
  });

  it("keeps a place that has an entry, and its text; visits of it and skipped names are left out", () => {
    const entries = [{ id: 5, data: { name: "Kajen", description: "Postens text" } }];
    const withLinked = [...sessions, session(4, 50, { places: [{ stashId: 5, name: "Kajen" }] })];
    const groups = planPlaceMerge(withLinked, entries, new Set(["tornet"]));
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ key: "kajen", keep: 5, text: { name: "Kajen", description: "Postens text" }, ownTexts: 4 });
    expect(groups[0].visits).toHaveLength(4);
  });
});

describe("placedSessionData", () => {
  it("points the visits at their place, keeps a differing description in ownDescription, and links places by name", () => {
    const data = {
      places: [{ name: "Kajen", description: "Våt sten", day: "1", visited: true }, { name: "Kajen", description: "Dimma över vattnet", day: "2" }],
      encounters: [{ name: "Bakhållet", location: "kajen" }],
      npcs: [{ name: "Oda", plannedLocation: "Bakhållet" }, { name: "Ulf", plannedLocation: "Ingenstans" }, { name: "Bo", plannedLocation: "Tornet" }],
      readAloud: [{ title: "Rösten", linkedType: "npc", linkedTo: "Kajen" }, { title: "Dimman", linkedType: "place", linkedTo: "Kajen" }],
    };
    const groups = planPlaceMerge([session(1, 100, data)], [{ id: 9, data: { name: "Tornet", description: "" } }]);
    const resolved = groups.map((g) => ({ ...g, id: 5 }));
    const counts: LinkCounts = { linked: 0, sceneNames: 0, unknown: 0 };
    const out = placedSessionData(data, 1, resolved, placeIdsByKey([{ id: 9, data: { name: "Tornet" } }], resolved), counts);

    expect(out.places).toEqual([
      { name: "Kajen", description: "Dimma över vattnet", day: "1", visited: true, stashId: 5, ownDescription: "Våt sten" },
      { name: "Kajen", description: "Dimma över vattnet", day: "2", stashId: 5, ownDescription: "" },
    ]);
    expect(out.encounters).toEqual([{ name: "Bakhållet", location: "kajen", locationRef: { id: 5, name: "kajen" } }]);
    // A link to a place only another session visits gets its id too.
    expect(out.npcs).toEqual([data.npcs[0], data.npcs[1], { name: "Bo", plannedLocation: "Tornet", plannedLocationRef: { id: 9, name: "Tornet" } }]);
    expect(out.readAloud).toEqual([data.readAloud[0], { ...data.readAloud[1], linkedRef: { id: 5, name: "Kajen" } }]);
    expect(counts).toEqual({ linked: 3, sceneNames: 1, unknown: 1 });

    // Run again on the result: nothing changes.
    const again = { ...data, ...out };
    const second = planPlaceMerge([session(1, 100, again)], [{ id: 5, data: { name: "Kajen" } }, { id: 9, data: { name: "Tornet" } }]);
    expect(second).toEqual([]);
    expect(placedSessionData(again, 1, [], placeIdsByKey([{ id: 5, data: { name: "Kajen" } }], []), { linked: 0, sceneNames: 0, unknown: 0 })).toEqual({});
  });
});
