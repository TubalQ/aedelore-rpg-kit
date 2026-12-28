import { describe, expect, it } from "vitest";
import { newEnemy } from "@/lib/schemas/session";
import { nextEnemyNames } from "./enemy-template";
import { nextEnemyNames as mcpNextEnemyNames } from "../../../mcp/src/tools/session/enemy-template";

// The MCP numbers copies of a template with its own copy of the app's
// numbering (it is built on its own). The same cases run against both, so the
// two cannot drift apart.

const named = (...names: string[]) => names.map((name) => newEnemy({ name }));
const cases: [string, number, string[]][] = [
  ["Sentry", 1, []],
  ["Sentry", 3, []],
  ["Sentry", 2, ["Sentry"]],
  ["Sentry", 2, ["Sentry 1", "Sentry 2", "Bandit"]],
  ["Guard", 1, ["Guard", "Guard"]],
  ["Guard", 1, ["Guard", "Guard 5"]],
  ["Guard", 2, ["Guard Captain", "Guardian 2"]],
  ["  Guard ", 1, ["guard"]],
];

describe("the MCP's numbering of copies", () => {
  it.each(cases)("%s x%d after %j names the same as the app", (base, count, existing) => {
    expect(mcpNextEnemyNames(base, count, named(...existing))).toEqual(nextEnemyNames(base, count, named(...existing)));
  });

  // Copies of a bestiary creature count by its slug, whatever language their names are in.
  const copies = [
    newEnemy({ name: "Wolf 1", creature: "wolf" }),
    newEnemy({ name: "Wolf 2", creature: "wolf" }),
    newEnemy({ name: "Varg", creature: "wolf" }),
    newEnemy({ name: "Wolf 9", creature: "wolf", templateId: 3 }),
    newEnemy({ name: "Bear 4", creature: "bear" }),
  ];
  it.each([
    ["Varg", 2, "wolf", ["Varg 4", "Varg 5"]],
    // A stash template's "Wolf 9" counts by its name, so no name is taken twice.
    ["Wolf", 1, "wolf", ["Wolf 10"]],
    ["Varg", 1, undefined, ["Varg 2"]],
    ["Björn", 1, "bear", ["Björn 5"]],
    ["Lo", 1, "lynx", ["Lo"]],
  ] as const)("%s x%d of creature %s after Wolf and Varg copies", (base, count, creature, expected) => {
    expect(nextEnemyNames(base, count, copies, creature)).toEqual(expected);
    expect(mcpNextEnemyNames(base, count, copies, creature)).toEqual(expected);
  });
});
