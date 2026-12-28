import { describe, expect, it } from "vitest";
import { isReservedCharacterName } from "./visibility";
import { isGivenTo, isVisibleTo } from "./session";
import { CreateCharacterSchema, UpdateCharacterSchema } from "./character";

describe("reserved character names", () => {
  it("are the visibility values, in any case and with surrounding spaces", () => {
    for (const n of ["dm", "DM", "Dm", " dm ", "all", "ALL", " All"]) expect(isReservedCharacterName(n), n).toBe(true);
  });

  it("do not catch names that merely contain them", () => {
    for (const n of ["Dmitri", "Allan", "d m", "dmm", "Mira"]) expect(isReservedCharacterName(n), n).toBe(false);
  });

  it("are refused when a character is created or renamed, with a message saying why", () => {
    const created = CreateCharacterSchema.safeParse({ name: "dm" });
    expect(created.success).toBe(false);
    expect(JSON.stringify(created.error?.issues)).toContain("reserved");
    expect(UpdateCharacterSchema.safeParse({ name: " All " }).success).toBe(false);
    expect(CreateCharacterSchema.safeParse({ name: "Dmitri" }).success).toBe(true);
    // Renaming is optional: an update without a name is untouched.
    expect(UpdateCharacterSchema.safeParse({ data: {} }).success).toBe(true);
  });
});

describe("isVisibleTo", () => {
  const cases: [string | string[], string | null, boolean][] = [
    ["all", "Mira", true],
    ["all", null, true],
    ["dm", "Mira", false],
    ["dm", null, false],
    [["Mira"], "Mira", true],
    [["Mira"], "Arvid", false],
    ["Mira", "Mira", true],
    ["Mira", "Arvid", false],
    [["Mira", "all"], "Arvid", true],
    // A character called "dm" must not see what is hidden from players.
    ["dm", "dm", false],
    ["dm", "DM", false],
    ["dm", " dm ", false],
    [["dm"], "dm", false],
    // ...nor match a list by a reserved name; what everyone sees it still sees.
    [["all"], "all", true],
    ["all", "dm", true],
  ];
  // Names stored without ids, from older saves, match by name.
  it.each(cases)("visibleTo %j for %j is %s", (visibleTo, name, expected) => {
    expect(isVisibleTo(visibleTo, [], name === null ? null : { id: 7, name })).toBe(expected);
  });
});

describe("isVisibleTo and isGivenTo with character ids", () => {
  const aria = { id: 1, name: "Aria" };
  const newAria = { id: 2, name: "Aria" };
  const renamed = { id: 1, name: "Aria the Bold" };

  it("a name stored with an id matches only that character, whoever has the name now", () => {
    expect(isVisibleTo(["Aria"], [{ id: 1, name: "Aria" }], aria)).toBe(true);
    expect(isVisibleTo(["Aria"], [{ id: 1, name: "Aria" }], newAria)).toBe(false);
    expect(isGivenTo(["Aria"], [{ id: 1, name: "Aria" }], newAria)).toBe(false);
  });

  it("the id still matches after the character is renamed", () => {
    expect(isVisibleTo(["Aria"], [{ id: 1, name: "Aria" }], renamed)).toBe(true);
    expect(isGivenTo(["Aria"], [{ id: 1, name: "Aria" }], renamed)).toBe(true);
  });

  it("a name without an id in the same list still matches by name", () => {
    const refs = [{ id: 1, name: "Aria" }];
    expect(isVisibleTo(["Aria", "Bo"], refs, { id: 9, name: "Bo" })).toBe(true);
    expect(isGivenTo(["Aria", "Bo"], refs, { id: 9, name: "Bo" })).toBe(true);
  });

  it("an id counts only while its name is in the list", () => {
    expect(isVisibleTo(["Bo"], [{ id: 1, name: "Aria" }], aria)).toBe(false);
    expect(isVisibleTo("dm", [{ id: 1, name: "Aria" }], aria)).toBe(false);
    expect(isGivenTo([], [{ id: 1, name: "Aria" }], aria)).toBe(false);
  });

  it("everyone still sees what is shared with all, also without a character", () => {
    expect(isVisibleTo("all", [{ id: 1, name: "Aria" }], null)).toBe(true);
    expect(isVisibleTo(["Aria"], [{ id: 1, name: "Aria" }], null)).toBe(false);
  });
});
