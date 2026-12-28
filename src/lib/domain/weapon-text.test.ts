import { describe, expect, it } from "vitest";
import { signedBonus, weaponDamageBonus } from "./weapon-text";

describe("signedBonus", () => {
  it("adds a plus to an unsigned bonus and keeps a signed one", () => {
    expect(signedBonus("2")).toBe("+2");
    expect(signedBonus("0")).toBe("+0");
    expect(signedBonus("+1")).toBe("+1");
    expect(signedBonus("-1")).toBe("-1");
  });

  it("gives nothing for an empty bonus, not a lone plus", () => {
    expect(signedBonus("")).toBe("");
    expect(signedBonus("  ")).toBe("");
  });
});

describe("weaponDamageBonus", () => {
  it("joins damage and bonus", () => {
    expect(weaponDamageBonus({ damage: "1d6", bonus: "2" })).toBe("1d6, +2");
  });

  it("leaves out an empty bonus", () => {
    expect(weaponDamageBonus({ damage: "1d6", bonus: "" })).toBe("1d6");
  });

  it("leaves out an empty damage", () => {
    expect(weaponDamageBonus({ damage: "", bonus: "+1" })).toBe("+1");
  });

  it("is empty when both are", () => {
    expect(weaponDamageBonus({ damage: " ", bonus: "" })).toBe("");
  });
});
