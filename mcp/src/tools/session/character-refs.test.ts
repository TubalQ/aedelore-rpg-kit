import { test } from "node:test";
import assert from "node:assert/strict";
import { assignPatch, setGivenTo } from "./character-refs.js";

// The app keys visibleTo/givenTo on character ids. A name that stays
// in the list the AI sets keeps its id; a name that is new has none, and the
// app looks it up; a record the patch leaves alone keeps its ids.

test("a patch that sets visibleTo or givenTo drops the ids of the names that left it", () => {
  const item: Record<string, unknown> = {
    name: "Map",
    visibleTo: ["Aria"],
    visibleToRefs: [{ id: 1, name: "Aria" }],
    givenTo: ["Aria"],
    givenToRefs: [{ id: 1, name: "Aria" }],
  };
  assignPatch(item, { givenTo: ["Bo"] });
  assert.deepEqual(item.givenTo, ["Bo"]);
  assert.deepEqual(item.givenToRefs, []);
  assert.deepEqual(item.visibleToRefs, [{ id: 1, name: "Aria" }]);

  assignPatch(item, { visibleTo: "all" });
  assert.deepEqual(item.visibleToRefs, []);
});

test("a name that stays in the list keeps its id: the Aria in the trash, not a new Aria", () => {
  // Aria (id 1) was shown the contact and is in the trash; a new Aria (id 2)
  // took the name. The AI read ["Aria"] and adds Bo.
  const npc: Record<string, unknown> = { name: "Contact", visibleTo: ["Aria"], visibleToRefs: [{ id: 1, name: "Aria" }] };
  assignPatch(npc, { visibleTo: ["Aria", "Bo"] });
  assert.deepEqual(npc.visibleTo, ["Aria", "Bo"]);
  assert.deepEqual(npc.visibleToRefs, [{ id: 1, name: "Aria" }]);

  // Sent back unchanged: still the same Aria.
  assignPatch(npc, { visibleTo: ["Aria"] });
  assert.deepEqual(npc.visibleToRefs, [{ id: 1, name: "Aria" }]);

  const item: Record<string, unknown> = { name: "Map", givenTo: ["Aria"], givenToRefs: [{ id: 1, name: "Aria" }] };
  assignPatch(item, { givenTo: ["Aria", "Bo"] });
  assert.deepEqual(item.givenToRefs, [{ id: 1, name: "Aria" }]);
});

test("a single name as visibleTo keeps its id too, and broken refs are dropped", () => {
  const npc: Record<string, unknown> = {
    name: "Guard",
    visibleTo: ["Aria"],
    visibleToRefs: [{ id: 1, name: "Aria" }, { id: "x", name: "Aria" }, null],
  };
  assignPatch(npc, { visibleTo: "Aria" });
  assert.deepEqual(npc.visibleToRefs, [{ id: 1, name: "Aria" }]);
});

test("a patch of other fields keeps the ids", () => {
  const npc: Record<string, unknown> = { name: "Guard", visibleTo: ["Aria"], visibleToRefs: [{ id: 1, name: "Aria" }] };
  assignPatch(npc, { description: "Tall" });
  assert.deepEqual(npc.visibleToRefs, [{ id: 1, name: "Aria" }]);
  assert.equal(npc.description, "Tall");
});

test("handing a record to one character sets its name and id", () => {
  const item: Record<string, unknown> = { name: "Map", givenTo: ["Arvid"], givenToRefs: [{ id: 1, name: "Arvid" }] };
  setGivenTo(item, { id: 3, name: "Bo" });
  assert.deepEqual(item.givenTo, ["Bo"]);
  assert.deepEqual(item.givenToRefs, [{ id: 3, name: "Bo" }]);
});
