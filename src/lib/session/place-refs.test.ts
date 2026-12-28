import { describe, expect, it } from "vitest";
import { SessionDataSchema, newEncounter, newItem, newNpc, newPlace, newReadAloud } from "@/lib/schemas/session";
import { adoptPlaceRefs, linkPlaceRefs, placeResolver, refHolds, syncPlaceInSession, usesPlace, withCurrentPlaceNames } from "./place-refs";
import { buildScenePlan } from "./scenes";

const kajen = { id: 7, name: "Kajen" };

describe("refHolds", () => {
  it("holds only while the ref's name is the link's name", () => {
    expect(refHolds("Kajen", kajen)).toBe(true);
    expect(refHolds(" Kajen ", kajen)).toBe(true);
    expect(refHolds("Torget", kajen)).toBe(false);
    expect(refHolds("", { id: 7, name: "" })).toBe(false);
    expect(refHolds("Kajen", null)).toBe(false);
  });
});

describe("linkPlaceRefs", () => {
  const places = [kajen, { id: 8, name: "Torget" }];

  it("links a name to the place with exactly that name, in any case; a scene name, an unknown name and other link types stay names", () => {
    const out = linkPlaceRefs(
      {
        encounters: [{ name: "Torget", location: "kajen" }],
        npcs: [{ name: "Oda", plannedLocation: "Kajen" }, { name: "Bo", plannedLocation: "Torget" }, { name: "Ulf", plannedLocation: "Ingenstans" }],
        readAloud: [{ title: "a", linkedType: "place", linkedTo: "Kajen" }, { title: "b", linkedType: "npc", linkedTo: "Kajen", linkedRef: kajen }],
      },
      places,
      ["Torget"],
    );
    expect((out.encounters as { locationRef: unknown }[])[0].locationRef).toEqual({ id: 7, name: "kajen" });
    // "Torget" is a scene in this session: the planned location is the scene.
    expect((out.npcs as { plannedLocationRef: unknown }[]).map((n) => n.plannedLocationRef)).toEqual([kajen, null, null]);
    expect((out.readAloud as { linkedRef: unknown }[]).map((r) => r.linkedRef)).toEqual([kajen, null]);
  });

  it("keeps a ref that holds and gives the link the place's current name; a ref that no longer holds gives way to the name", () => {
    const out = linkPlaceRefs(
      { items: [{ plannedLocation: "Kajen", plannedLocationRef: { id: 8, name: "Kajen" } }, { plannedLocation: "Kajen", plannedLocationRef: { id: 8, name: "Gamla" } }] },
      places,
      [],
    );
    expect(out.items).toEqual([
      { plannedLocation: "Torget", plannedLocationRef: { id: 8, name: "Torget" } },
      { plannedLocation: "Kajen", plannedLocationRef: kajen },
    ]);
  });

  it("gives no ref to a link to the session's own copy of a place (a visit without an entry), even one sent with a ref", () => {
    const out = linkPlaceRefs(
      {
        encounters: [{ name: "Bakhållet", location: "kajen" }, { name: "Mötet", location: "Kajen", locationRef: kajen }, { name: "Torgdagen", location: "Torget" }],
      },
      places,
      [],
      [{ name: "Kajen", stashId: null }, { name: "Torget", stashId: null }, { name: "Torget", stashId: 8 }],
    );
    // Torget has a visit with the entry too: that visit is the place.
    expect((out.encounters as { locationRef: unknown }[]).map((e) => e.locationRef)).toEqual([null, null, { id: 8, name: "Torget" }]);
  });
});

describe("withCurrentPlaceNames", () => {
  it("shows a link with a ref by the place's current name, and leaves the rest", () => {
    const data = SessionDataSchema.parse({ encounters: [newEncounter({ location: "Kajen", locationRef: kajen }), newEncounter({ location: "Kajen" })] });
    const out = withCurrentPlaceNames(data, new Map([[7, "Hamnen"]]));
    expect(out.encounters.map((e) => [e.location, e.locationRef])).toEqual([["Hamnen", { id: 7, name: "Hamnen" }], ["Kajen", null]]);
    expect(withCurrentPlaceNames(data, new Map([[7, "Kajen"]]))).toBe(data);
  });
});

describe("syncPlaceInSession", () => {
  it("renames the visits and the links with the id, and nothing else", () => {
    const data = {
      places: [{ stashId: 7, name: "Kajen", description: "Gammal" }, { stashId: 7, name: "", description: "" }, { name: "Kajen" }],
      npcs: [{ plannedLocation: "Kajen", plannedLocationRef: kajen }, { plannedLocation: "Kajen" }],
      readAloud: [{ linkedType: "place", linkedTo: "Kajen", linkedRef: kajen }],
    };
    const out = syncPlaceInSession(data, 7, { name: "Hamnen", description: "Ny" });
    expect(out.places).toEqual([{ stashId: 7, name: "Hamnen", description: "Ny" }, { stashId: 7, name: "", description: "" }, { name: "Kajen" }]);
    expect(out.npcs).toEqual([{ plannedLocation: "Hamnen", plannedLocationRef: { id: 7, name: "Hamnen" } }, { plannedLocation: "Kajen" }]);
    expect(out.readAloud).toEqual([{ linkedType: "place", linkedTo: "Hamnen", linkedRef: { id: 7, name: "Hamnen" } }]);
    expect(syncPlaceInSession(data, 9, { name: "X", description: "" })).toEqual({});
  });

  it("says whether data uses a place by id", () => {
    expect(usesPlace({ places: [{ stashId: 7 }] }, 7)).toBe(true);
    expect(usesPlace({ items: [{ plannedLocation: "Kajen", plannedLocationRef: kajen }] }, 7)).toBe(true);
    expect(usesPlace({ items: [{ plannedLocation: "Kajen" }] }, 7)).toBe(false);
  });
});

describe("placeResolver", () => {
  it("is the same place by id, or else by name", () => {
    const places = placeResolver([{ stashId: 7, name: "Kajen" }, { stashId: null, name: "Torget" }]);
    expect(places.link("Hamnen", { id: 7, name: "Hamnen" })).toBe("#7");
    expect(places.link("kajen", null)).toBe("#7");
    expect(places.visit({ stashId: null, name: "Torget" })).toBe(places.link("Torget", null));
    expect(places.link("", null)).toBe("");
  });
});

describe("the scene plan on place ids", () => {
  it("keeps content in the scene while the visit is renamed in the editor, before the save moves the names", () => {
    const data = SessionDataSchema.parse({
      places: [newPlace({ stashId: 7, name: "Hamnen", day: "1" })],
      encounters: [newEncounter({ name: "Bakhållet", location: "Kajen", locationRef: kajen, day: "1" })],
      npcs: [newNpc({ name: "Oda", plannedLocation: "Kajen", plannedLocationRef: kajen, day: "1" })],
      readAloud: [newReadAloud({ title: "Dimman", linkedType: "place", linkedTo: "Kajen", linkedRef: kajen, day: "1" })],
    });
    const plan = buildScenePlan(data);
    expect(plan.scenes[0]).toMatchObject({ npcs: [0], readAloud: [0] });
    expect(plan.loose.places).toEqual([]);
  });

  it("a link with a place id is a place, not a scene with the same name; the same place on two days has a scene each day", () => {
    const data = SessionDataSchema.parse({
      places: [newPlace({ stashId: 7, name: "Kajen", day: "1" }), newPlace({ stashId: 7, name: "Kajen", day: "2" })],
      encounters: [
        newEncounter({ name: "Kajen", location: "Torget", day: "1" }),
        newEncounter({ name: "Natten", location: "Kajen", locationRef: kajen, day: "2" }),
      ],
      items: [newItem({ name: "Nyckeln", plannedLocation: "Kajen", plannedLocationRef: kajen, day: "1" }), newItem({ name: "Kartan", plannedLocation: "Kajen", day: "1" })],
    });
    const plan = buildScenePlan(data);
    // By id: the place Kajen, whose only scene is on day 2. By name only: the scene called Kajen.
    expect(plan.scenes[1].items).toEqual([0]);
    expect(plan.scenes[0].items).toEqual([1]);
    // Today's rule stays: a visit is in a scene when any scene is at its place, on any day.
    expect(plan.loose.places).toEqual([]);
  });
});

describe("adoptPlaceRefs", () => {
  it("gives a local link the server's ref when its name is the same, and keeps a ref it has", () => {
    const local = SessionDataSchema.parse({ npcs: [newNpc({ plannedLocation: "Kajen" }), newNpc({ plannedLocation: "Torget hörnet" })] });
    const saved = SessionDataSchema.parse({ npcs: [newNpc({ plannedLocation: "Kajen", plannedLocationRef: kajen }), newNpc({ plannedLocation: "Torget", plannedLocationRef: { id: 8, name: "Torget" } })] });
    const out = adoptPlaceRefs(local, saved);
    expect(out.npcs.map((n) => n.plannedLocationRef)).toEqual([kajen, null]);
    expect(adoptPlaceRefs(out, saved)).toBe(out);
  });
});
