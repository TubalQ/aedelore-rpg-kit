import { describe, expect, it } from "vitest";
import { givenAfterGive, givenAfterTakeBack, holderId, holdersOf, holdsIt, withGivenTo, type Holders } from "./give";
import { toNameList } from "@/lib/schemas/tolerant";
import { SessionEquipmentSchema, SessionItemSchema, isGivenTo } from "@/lib/schemas/session";

const arvid = { id: 1, name: "Arvid" };
const sigrun = { id: 2, name: "Sigrun" };
const bo = { id: 3, name: "Bo" };
const holders = (...refs: { id: number; name: string }[]): Holders => ({ givenTo: refs.map((r) => r.name), givenToRefs: refs });

describe("givenTo as a list of holders", () => {
  it("reads an older row's single name as a one-name list, and an empty one as nobody", () => {
    expect(SessionItemSchema.parse({ name: "Map", givenTo: "Arvid" }).givenTo).toEqual(["Arvid"]);
    expect(SessionItemSchema.parse({ name: "Map", givenTo: "" }).givenTo).toEqual([]);
    expect(SessionItemSchema.parse({ name: "Map" }).givenTo).toEqual([]);
    expect(SessionEquipmentSchema.parse({ name: "Blade", givenTo: "Sigrun" }).givenTo).toEqual(["Sigrun"]);
  });

  it("keeps a list, without blanks, duplicates or non-strings", () => {
    expect(toNameList(["Arvid", " Sigrun ", "", "Arvid", 3, null])).toEqual(["Arvid", "Sigrun"]);
    expect(toNameList(42)).toEqual([]);
  });

  it("is given to every holder, and never to no character", () => {
    expect(isGivenTo(["Arvid", "Sigrun"], [], sigrun)).toBe(true);
    expect(isGivenTo(["Arvid"], [], sigrun)).toBe(false);
    expect(isGivenTo([""], [], null)).toBe(false);
  });
});

describe("who holds it", () => {
  const trashedAria = { id: 9, name: "Aria" };
  const newAria = { id: 4, name: "Aria" };

  it("a name with an id is that character only", () => {
    expect(holdsIt(holders(trashedAria), trashedAria)).toBe(true);
    expect(holdsIt(holders(trashedAria), newAria)).toBe(false);
  });

  it("a name without an id is whoever has the name", () => {
    expect(holdsIt({ givenTo: ["Aria"], givenToRefs: [] }, newAria)).toBe(true);
  });

  it("lists two characters with the same name as two holders", () => {
    const both = { givenTo: ["Aria", "Bo"], givenToRefs: [trashedAria, newAria] };
    expect(holdersOf(both)).toEqual([trashedAria, newAria, { id: null, name: "Bo" }]);
    expect(holdersOf({ givenTo: ["Bo", "Aria"], givenToRefs: [newAria] })).toEqual([{ id: null, name: "Bo" }, newAria]);
  });
});

describe("giving and taking back", () => {
  it("a move leaves only the new holder, with its id", () => {
    expect(givenAfterGive(holders(arvid, sigrun), bo, "move")).toEqual(holders(bo));
  });

  it("sharing adds the new holder once", () => {
    expect(givenAfterGive(holders(arvid), bo, "share")).toEqual(holders(arvid, bo));
    expect(givenAfterGive(holders(arvid), arvid, "share")).toEqual(holders(arvid));
  });

  it("sharing with a name stored without an id gives that name the id", () => {
    expect(givenAfterGive({ givenTo: ["Bo"], givenToRefs: [] }, bo, "share")).toEqual(holders(bo));
  });

  it("taking back removes one holder and its id", () => {
    expect(givenAfterTakeBack(holders(arvid, bo), arvid)).toEqual(holders(bo));
    expect(givenAfterTakeBack(holders(bo), arvid)).toEqual(holders(bo));
    expect(givenAfterTakeBack({ givenTo: ["Bo", "Arvid"], givenToRefs: [arvid] }, { id: 3, name: "Bo" })).toEqual(holders(arvid));
  });

  it("of two characters with the same name, takes back from the one picked only", () => {
    // Aria (id 9) is in the trash, Aria (id 4) took the name and was given it too.
    const both = { givenTo: ["Aria"], givenToRefs: [{ id: 9, name: "Aria" }, { id: 4, name: "Aria" }] };
    expect(givenAfterTakeBack(both, { id: 9, name: "Aria" })).toEqual({ givenTo: ["Aria"], givenToRefs: [{ id: 4, name: "Aria" }] });
    expect(givenAfterTakeBack(both, { id: 4, name: "Aria" })).toEqual({ givenTo: ["Aria"], givenToRefs: [{ id: 9, name: "Aria" }] });
  });

  it("takes back from the character stored with the name, else the one called so", () => {
    expect(holderId({ id: 1, name: "Arvid" }, [{ id: 5, name: "Arvid" }])).toBe(1);
    expect(holderId({ id: null, name: "Bo" }, [bo])).toBe(3);
    expect(holderId({ id: null, name: "Ghost" }, [bo])).toBeNull();
  });
});

describe("withGivenTo", () => {
  type E = { stashId: number | null; name: string; givenTo: string[]; givenToRefs: { id: number; name: string }[]; found?: boolean };
  const list: E[] = [
    { stashId: 1, name: "Map", givenTo: [], givenToRefs: [] },
    { stashId: 2, name: "Key", ...holders(arvid) },
    { stashId: null, name: "Coin", givenTo: [], givenToRefs: [] },
  ];
  const toBo = (cur: Holders) => givenAfterGive(cur, bo, "move");

  it("changes the entry at the index when it is still the same entry", () => {
    expect(withGivenTo(list, 1, { stashId: 2, name: "Key" }, toBo)[1]).toMatchObject(holders(bo));
  });

  it("finds the entry by stash id when the list shifted while the server answered", () => {
    const shifted = [list[2], list[0], list[1]];
    const out = withGivenTo(shifted, 1, { stashId: 2, name: "Key" }, toBo);
    expect(out.map((e) => e.givenTo)).toEqual([[], [], ["Bo"]]);
  });

  it("finds an entry without stash id by name, and applies extra fields", () => {
    const out = withGivenTo(list, 0, { stashId: null, name: "Coin" }, toBo, { found: true });
    expect(out[2]).toEqual({ stashId: null, name: "Coin", ...holders(bo), found: true });
    expect(out[0]).toBe(list[0]);
  });

  it("returns the same list when the entry is gone", () => {
    expect(withGivenTo(list, 0, { stashId: 99, name: "Gone" }, toBo)).toBe(list);
  });
});
