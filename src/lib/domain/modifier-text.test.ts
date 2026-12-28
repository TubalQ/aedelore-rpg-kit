import { describe, expect, it } from "vitest";
import { ATTRIBUTE_NAMES } from "./attributes";
import { penaltySkills } from "./armor";
import {
  parseAdvantages,
  parsePenalties,
  penaltyOptionFor,
  serializeAdvantages,
  serializePenalties,
} from "./modifier-text";

describe("parseAdvantages", () => {
  it("reads nothing from an empty or blank string", () => {
    expect(parseAdvantages("")).toEqual({ entries: [], unparseable: false });
    expect(parseAdvantages("   ")).toEqual({ entries: [], unparseable: false });
  });

  it("reads each value and stat, with or without a plus", () => {
    expect(parseAdvantages("+3 Stealth, 2 Perception")).toEqual({
      entries: [{ value: 3, stat: "Stealth" }, { value: 2, stat: "Perception" }],
      unparseable: false,
    });
  });

  it("reads a bare stat name of the system as +1", () => {
    const stat = ATTRIBUTE_NAMES[0];
    expect(parseAdvantages(stat)).toEqual({ entries: [{ value: 1, stat }], unparseable: false });
  });

  it("gives up on text that is neither", () => {
    expect(parseAdvantages("+1 Stealth, sees in the dark")).toEqual({ entries: [], unparseable: true });
  });
});

describe("serializeAdvantages", () => {
  it("writes each entry with a plus, joined by commas", () => {
    expect(serializeAdvantages([{ value: 3, stat: "Stealth" }, { value: 1, stat: "Perception" }])).toBe("+3 Stealth, +1 Perception");
    expect(serializeAdvantages([])).toBe("");
  });

  it("reads back what it wrote", () => {
    const entries = [{ value: 2, stat: "Stealth" }];
    expect(parseAdvantages(serializeAdvantages(entries)).entries).toEqual(entries);
  });
});

describe("parsePenalties", () => {
  it("reads nothing from an empty or blank string", () => {
    expect(parsePenalties("")).toEqual({ entries: [], unparseable: false });
    expect(parsePenalties("  ")).toEqual({ entries: [], unparseable: false });
  });

  it("reads each negative value and token", () => {
    expect(parsePenalties("-1 Stl, -2 Acro")).toEqual({
      entries: [{ value: -1, token: "Stl" }, { value: -2, token: "Acro" }],
      unparseable: false,
    });
  });

  it("gives up on free text and on a positive value", () => {
    expect(parsePenalties("Dexterity checks")).toEqual({ entries: [], unparseable: true });
    expect(parsePenalties("-1 Stl, 1 Acro")).toEqual({ entries: [], unparseable: true });
  });
});

describe("serializePenalties", () => {
  it("writes each entry as value and token, joined by commas", () => {
    expect(serializePenalties([{ value: -1, token: "Stl" }, { value: -3, token: "Acro" }])).toBe("-1 Stl, -3 Acro");
    expect(serializePenalties([])).toBe("");
  });
});

describe("penaltyOptionFor", () => {
  const options = penaltySkills();

  it("finds the option by its token", () => {
    const first = options[0];
    if (!first) return;
    expect(penaltyOptionFor(options, first.token)).toBe(first);
  });

  it("finds the same option by the skill's own name", () => {
    const first = options[0];
    if (!first) return;
    expect(penaltyOptionFor(options, first.skill)).toBe(first);
  });

  it("finds none for a token the system does not know", () => {
    expect(penaltyOptionFor(options, "Nope")).toBeUndefined();
  });
});
