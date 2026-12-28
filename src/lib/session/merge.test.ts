import { describe, expect, it } from "vitest";
import { mergeSessionAgainstBase, sessionBaseAfterSave, withSessionBase } from "./merge";

const npc = (name: string, notes = "", status = "unused") => ({ name, notes, status });

describe("mergeSessionAgainstBase", () => {
  it("writes the save as it is when nothing changed since the base", () => {
    const base = { npcs: [npc("Alfa"), npc("Beta")] };
    const patch = { npcs: [npc("Alfa", "note"), npc("Beta")] };
    expect(mergeSessionAgainstBase(base, patch, base)).toEqual({ patch, conflicts: [], merged: [] });
  });

  it("writes a key without a base as before", () => {
    const stored = { hook: "changed elsewhere" };
    expect(mergeSessionAgainstBase(stored, { hook: "mine" }, {}).patch).toEqual({ hook: "mine" });
  });

  it("keeps both sides when they changed different elements (the two-tab case)", () => {
    const base = { npcs: [npc("Alfa"), npc("Beta")] };
    const stored = { npcs: [npc("Alfa"), npc("Beta2")] };
    const patch = { npcs: [npc("Alfa", "del0 del1"), npc("Beta")] };
    const result = mergeSessionAgainstBase(stored, patch, base);
    expect(result.conflicts).toEqual([]);
    expect(result.merged).toEqual(["npcs"]);
    expect(result.patch.npcs).toEqual([npc("Alfa", "del0 del1"), npc("Beta2")]);
  });

  it("keeps both sides when they changed different fields of the same element", () => {
    const base = { npcs: [npc("Alfa")] };
    const stored = { npcs: [npc("Alfa", "", "used")] };
    const patch = { npcs: [npc("Alfa", "my note")] };
    expect(mergeSessionAgainstBase(stored, patch, base).patch.npcs).toEqual([npc("Alfa", "my note", "used")]);
  });

  it("merges inside a nested list: damage to one enemy, a note on the encounter", () => {
    const enc = (notes: string, hp: number[]) => ({ name: "Bakhåll", notes, enemies: hp.map((h, i) => ({ name: `Goblin ${i + 1}`, hp: h })) });
    const base = { encounters: [enc("", [10, 10])] };
    const stored = { encounters: [enc("", [10, 4])] };
    const patch = { encounters: [enc("they flee at half", [9, 10])] };
    expect(mergeSessionAgainstBase(stored, patch, base).patch.encounters).toEqual([enc("they flee at half", [9, 4])]);
  });

  it("keeps elements added on both sides", () => {
    const base = { eventLog: [{ text: "a" }] };
    const stored = { eventLog: [{ text: "a" }, { text: "from the AI" }] };
    const patch = { eventLog: [{ text: "a" }, { text: "from the DM" }] };
    expect(mergeSessionAgainstBase(stored, patch, base).patch.eventLog).toEqual([{ text: "a" }, { text: "from the AI" }, { text: "from the DM" }]);
  });

  it("keeps a change on one side and an addition on the other", () => {
    const base = { npcs: [npc("Alfa")] };
    const stored = { npcs: [npc("Alfa"), npc("Gamma")] };
    const patch = { npcs: [npc("Alfa", "note")] };
    expect(mergeSessionAgainstBase(stored, patch, base).patch.npcs).toEqual([npc("Alfa", "note"), npc("Gamma")]);
  });

  it("reports a conflict when both sides changed the same field", () => {
    const base = { npcs: [npc("Alfa", "old")] };
    const stored = { npcs: [npc("Alfa", "theirs")] };
    const patch = { npcs: [npc("Alfa", "mine")], hook: "new hook" };
    const result = mergeSessionAgainstBase({ ...stored, hook: "" }, patch, { ...base, hook: "" });
    expect(result.conflicts).toEqual(["npcs"]);
    // The other key of the same save is still written.
    expect(result.patch).toEqual({ hook: "new hook" });
  });

  it("reports a conflict when one side removed an element and the other changed the list", () => {
    const base = { npcs: [npc("Alfa"), npc("Beta")] };
    const stored = { npcs: [npc("Beta")] };
    const patch = { npcs: [npc("Alfa", "note"), npc("Beta")] };
    expect(mergeSessionAgainstBase(stored, patch, base).conflicts).toEqual(["npcs"]);
  });

  it("does not mix fields of different elements after a removal plus an addition", () => {
    // The save removed Alfa and added Delta: same length, every position shifted.
    const base = { npcs: [npc("Alfa"), npc("Beta"), npc("Gamma")] };
    const stored = { npcs: [npc("Alfa"), npc("Beta", "their note"), npc("Gamma")] };
    const patch = { npcs: [npc("Beta"), npc("Gamma"), npc("Delta")] };
    expect(mergeSessionAgainstBase(stored, patch, base).conflicts).toEqual(["npcs"]);
  });

  it("does not merge fields of elements without a name (event log entries)", () => {
    const base = { eventLog: [{ text: "a", visibleTo: "all" }] };
    const stored = { eventLog: [{ text: "a", visibleTo: "dm" }] };
    const patch = { eventLog: [{ text: "a edited", visibleTo: "all" }] };
    expect(mergeSessionAgainstBase(stored, patch, base).conflicts).toEqual(["eventLog"]);
  });

  it("merges a rename on one side with another field on the other", () => {
    const base = { npcs: [npc("Alfa"), npc("Beta")] };
    const stored = { npcs: [npc("Alfa", "", "used"), npc("Beta")] };
    const patch = { npcs: [npc("Alfa the Grey"), npc("Beta")] };
    expect(mergeSessionAgainstBase(stored, patch, base).patch.npcs).toEqual([npc("Alfa the Grey", "", "used"), npc("Beta")]);
  });

  it("merges a note on one visit with a rename of the place on the stash page, when the session visits the place twice", () => {
    const visit = (name: string, day: string, notes = "") => ({ stashId: 7, name, day, notes });
    const base = { places: [visit("Kajen", "1"), visit("Kajen", "2")] };
    const stored = { places: [visit("Hamnen", "1"), visit("Hamnen", "2")] };
    const patch = { places: [visit("Kajen", "1"), visit("Kajen", "2", "vakten sover")] };
    const out = mergeSessionAgainstBase(stored, patch, base);
    expect(out.conflicts).toEqual([]);
    expect(out.patch.places).toEqual([visit("Hamnen", "1"), visit("Hamnen", "2", "vakten sover")]);
  });

  it("merges the fields of an object key (session notes)", () => {
    const base = { sessionNotes: { summary: "", followUp: "" } };
    const stored = { sessionNotes: { summary: "set by the AI", followUp: "" } };
    const patch = { sessionNotes: { summary: "", followUp: "ask about the map" } };
    expect(mergeSessionAgainstBase(stored, patch, base).patch.sessionNotes).toEqual({ summary: "set by the AI", followUp: "ask about the map" });
  });

  it("treats a retried save that did land as the writer's own (no conflict with itself)", () => {
    const base = { npcs: [npc("Alfa", "")] };
    const tried = { npcs: [npc("Alfa", "abc")] };
    const stored = tried;
    const patch = { npcs: [npc("Alfa", "abcdef")] };
    expect(mergeSessionAgainstBase(stored, patch, base, tried)).toEqual({ patch, conflicts: [], merged: [] });
  });

  it("keeps an element once when a retried save added it and the first try landed", () => {
    const base = { eventLog: [] as unknown[] };
    const stored = { eventLog: [{ text: "x" }] };
    const patch = { eventLog: [{ text: "x" }, { text: "y" }] };
    expect(mergeSessionAgainstBase(stored, patch, base).patch.eventLog).toEqual([{ text: "x" }, { text: "y" }]);
  });
});

describe("session bases", () => {
  it("records a key's base only the first time it is touched", () => {
    const first = withSessionBase({}, { hook: "a", prolog: "p" }, { hook: "ab" });
    expect(first).toEqual({ hook: "a" });
    expect(withSessionBase(first, { hook: "ab" }, { hook: "abc" })).toBe(first);
  });

  it("after a save: drops untouched keys, rebases touched ones", () => {
    const base = { hook: "a", npcs: [], items: [], places: [] };
    const patch = { hook: "b", npcs: ["sent"], items: ["sent"], places: ["sent"] };
    const saved = { hook: "b", npcs: ["stored"], items: ["stored+theirs"], places: ["theirs"] };
    const next = sessionBaseAfterSave(base, patch, saved, new Set(["npcs", "items", "places"]), ["places"], ["items"]);
    expect(next).toEqual({
      npcs: ["stored"], // written as sent: the stored value is the base
      items: ["sent"], // merged: the editor's copy still lacks the other change
      places: [], // conflict: the old base stays
    });
  });
});
