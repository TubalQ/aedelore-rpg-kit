import { describe, expect, it } from "vitest";
import { SessionDataSchema, newEncounter, newItem, newNpc, newPlace, newReadAloud } from "@/lib/schemas/session";
import { buildScenePlan, readAloudsInSceneTime, scenesOnDay } from "./scenes";

// Shapes like a real session's: one place (the ferry deck) hosts scenes on
// several nights, items link either to a place or to an encounter by name.
const data = SessionDataSchema.parse({
  encounters: [
    newEncounter({ name: "Draken Talar", location: "Färjan, nattdäck", day: "5", time: "night" }),
    newEncounter({ name: "Priset för Överfarten", location: "Färjan, nattdäck", day: "11", time: "night" }),
    newEncounter({ name: "Passet", location: "Bergspasset", day: "2", time: "afternoon" }),
    newEncounter({ name: "Tidigt", location: "Bergspasset", day: "2", time: "morning" }),
  ],
  places: [newPlace({ name: "Färjan, nattdäck" }), newPlace({ name: "Tornet", day: "3" })],
  npcs: [
    newNpc({ name: "Drakens Röst", plannedLocation: "Färjan, nattdäck", day: "5", time: "night" }),
    newNpc({ name: "Vandraren", plannedLocation: "Ingenstans" }),
  ],
  items: [newItem({ name: "Annas Flodkarta", plannedLocation: "Priset för Överfarten", day: "17" })],
  readAloud: [
    newReadAloud({ title: "Han är inte arg", linkedType: "encounter", linkedTo: "Draken Talar" }),
    newReadAloud({ title: "Rösten", linkedType: "npc", linkedTo: "Drakens Röst" }),
    newReadAloud({ title: "Fritt", linkedType: null, linkedTo: "" }),
  ],
});

describe("buildScenePlan", () => {
  const plan = buildScenePlan(data);

  it("places a place-linked NPC in the scene on the same day", () => {
    expect(plan.scenes[0].npcs).toEqual([0]);
    expect(plan.scenes[1].npcs).toEqual([]);
  });

  it("links an item to an encounter by name, whatever its day", () => {
    expect(plan.scenes[1].items).toEqual([0]);
  });

  it("follows encounter and npc links for read-alouds", () => {
    expect(plan.scenes[0].readAloud).toEqual([0, 1]);
    expect(plan.loose.readAloud).toEqual([2]);
  });

  it("keeps unmatched content and scene-less places loose", () => {
    expect(plan.loose.npcs).toEqual([1]);
    expect(plan.loose.places).toEqual([1]);
  });

  it("lists days ascending with no-day last, and sorts a day's scenes by time", () => {
    expect(plan.days).toEqual([2, 3, 5, 11, null]);
    expect(scenesOnDay(plan, data, 2).map((s) => s.index)).toEqual([3, 2]);
  });
});

// A read-aloud takes the day and time of the scene it is in.
describe("readAloudsInSceneTime", () => {
  const scene = SessionDataSchema.parse({
    encounters: [newEncounter({ name: "Gate", location: "Wall", day: "2", time: "night" })],
    npcs: [newNpc({ name: "Guard", plannedLocation: "Gate", day: "2", time: "night" })],
    readAloud: [
      newReadAloud({ title: "Bell", linkedType: "encounter", linkedTo: "Gate", day: "1", time: "morning" }),
      newReadAloud({ title: "Guard speaks", linkedType: "npc", linkedTo: "Guard" }),
      newReadAloud({ title: "Loose", day: "4", time: "dusk" }),
    ],
  });

  it("gives each read-aloud in a scene the scene's day and time, and keeps a loose one's", () => {
    expect(readAloudsInSceneTime(scene).map((r) => [r.title, r.day, r.time])).toEqual([
      ["Bell", "2", "night"],
      ["Guard speaks", "2", "night"],
      ["Loose", "4", "dusk"],
    ]);
  });

  it("returns the same list when nothing changes", () => {
    const settled = { ...scene, readAloud: readAloudsInSceneTime(scene) };
    expect(readAloudsInSceneTime(settled)).toBe(settled.readAloud);
  });
});
