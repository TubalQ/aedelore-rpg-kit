import { afterEach, describe, expect, it } from "vitest";
import { getSystem, setSystem } from "@/systems/runtime";
import type { VoidStageData } from "@/systems/types";
import { voidCorruption as voidCorruptionSchema, crossRefErrors } from "@/lib/schemas/system-data";
import {
  clampVoidCorruption,
  getVoidStages,
  gmTakesOverAt,
  localizeVoidStage,
  voidCorruptionMax,
  voidStageAt,
} from "./void-corruption";

const stage = (name: string, extra: Partial<VoidStageData> = {}): VoidStageData => ({
  name,
  description: `${name} text`,
  boon: `${name} boon`,
  abilityName: `${name} power`,
  ability: `${name} ability`,
  price: `${name} price`,
  ...extra,
});

const THREE = [stage("One"), stage("Two"), stage("Three", { gmTakesOver: true })];
const original = getSystem();
afterEach(() => setSystem(original));

describe("void corruption stages", () => {
  it("the meter is as long as the list of stages, and step n is the n-th stage", () => {
    expect(voidCorruptionMax(THREE)).toBe(3);
    expect(voidStageAt(0, THREE)).toBeNull();
    expect(voidStageAt(1, THREE)?.name).toBe("One");
    expect(voidStageAt(3, THREE)?.name).toBe("Three");
  });

  it("a stored step outside the meter reads as its nearest end", () => {
    expect(clampVoidCorruption(7, THREE)).toBe(3);
    expect(voidStageAt(7, THREE)?.name).toBe("Three");
    expect(clampVoidCorruption(-2, THREE)).toBe(0);
    expect(clampVoidCorruption(Number.NaN, THREE)).toBe(0);
    expect(clampVoidCorruption(2.7, THREE)).toBe(2);
  });

  it("the DM takes over from the stage that says so", () => {
    expect(gmTakesOverAt(2, THREE)).toBe(false);
    expect(gmTakesOverAt(3, THREE)).toBe(true);
    expect(gmTakesOverAt(9, THREE)).toBe(true);
  });

  it("a system without stages has no meter", () => {
    expect(voidCorruptionMax([])).toBe(0);
    expect(voidStageAt(2, [])).toBeNull();
    expect(gmTakesOverAt(2, [])).toBe(false);
  });

  it("reads the live system, so an edit in /system-admin counts at once", () => {
    setSystem({ ...original, voidCorruption: { stages: THREE } });
    expect(getVoidStages().map((s) => s.name)).toEqual(["One", "Two", "Three"]);
    expect(voidCorruptionMax()).toBe(3);
  });

  it("shows the Swedish text in Swedish mode, and the English base where Swedish is missing", () => {
    const s = stage("Murmur", { labelSv: "Mummel", labelEn: "The Murmur", boonSv: "+2 Människokännedom.", priceSv: "Lågor flämtar.", abilitySv: " " });
    expect(localizeVoidStage(s, "sv")).toMatchObject({ name: "Mummel", boon: "+2 Människokännedom.", price: "Lågor flämtar.", ability: "Murmur ability", description: "Murmur text" });
    expect(localizeVoidStage(s, "en")).toMatchObject({ name: "The Murmur", boon: "Murmur boon", price: "Murmur price", gmTakesOver: false });
    expect(localizeVoidStage(stage("Bare"), "sv").name).toBe("Bare");
  });
});

describe("saving the voidCorruption kind", () => {
  const refs = { attributeNames: [], skillNames: [], weaponNames: [], classNames: [], shieldNames: [], armorNames: [], bodyParts: [] };

  it("refuses two stages with one name and an empty name", () => {
    const twice = crossRefErrors("voidCorruption", { stages: [stage("One"), stage(" one ")] }, refs);
    expect(twice.errors).toHaveLength(1);
    expect(voidCorruptionSchema.safeParse({ stages: [stage(" ")] }).success).toBe(false);
  });

  it("takes a stage's bonuses and warns about one naming no known stat", () => {
    const named = { ...refs, attributeNames: ["Might"], skillNames: ["Sneak"] };
    const data = { stages: [stage("One", { bonuses: ["+2 Sneak", "+1 Might"] }), stage("Two", { bonuses: ["+2 Nothing"] })] };
    expect(voidCorruptionSchema.safeParse(data).success).toBe(true);
    const checked = crossRefErrors("voidCorruption", data, named);
    expect(checked.errors).toEqual([]);
    expect(checked.warnings).toHaveLength(1);
    expect(checked.warnings[0]).toContain("Nothing");
  });

  it("warns when the DM takes over before the last stage", () => {
    const early = crossRefErrors("voidCorruption", { stages: [stage("One", { gmTakesOver: true }), stage("Two")] }, refs);
    expect(early.errors).toEqual([]);
    expect(early.warnings).toHaveLength(1);
    expect(crossRefErrors("voidCorruption", { stages: THREE }, refs).warnings).toEqual([]);
  });

  it("warns when the stages moved or their number changed against the live list, since a step is a position", () => {
    const saved = { ...refs, savedVoidStages: ["One", "Two", "Three"] };
    expect(crossRefErrors("voidCorruption", { stages: THREE }, saved).warnings).toEqual([]);
    const swapped = crossRefErrors("voidCorruption", { stages: [THREE[1], THREE[0], THREE[2]] }, saved);
    expect(swapped.errors).toEqual([]);
    expect(swapped.warnings.join(" ")).toMatch(/order or number of stages changed/);
    expect(crossRefErrors("voidCorruption", { stages: THREE.slice(1) }, saved).warnings.join(" ")).toMatch(/order or number/);
  });
});
