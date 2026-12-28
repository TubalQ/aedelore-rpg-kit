import { describe, expect, it } from "vitest";
import { activeSystem, SYSTEMS } from "@/systems";
import { potions } from "@/lib/schemas/system-data";
import { SPECS, type KindSpec } from "./specs";

// The potions tab in /system-admin: every value a potion of either seed holds
// has a field, the Use block's HP roll and Arcana among them, and both seeds
// save through the potions schema.

function listSpec(s: KindSpec): Extract<KindSpec, { shape: "list" }> {
  if (s.shape !== "list") throw new Error("the potions tab is a list");
  return s;
}
const spec = listSpec(SPECS.potions);

describe("the potions tab", () => {
  it("has a field for every value of each seed's potions", () => {
    const keys = new Set(spec.row.map((f) => f.key));
    for (const system of Object.values(SYSTEMS)) {
      for (const p of system.potions.potions) for (const key of Object.keys(p)) expect(keys.has(key), `${system.id} ${p.id} ${key}`).toBe(true);
    }
  });

  it("edits the Use block's HP roll as text and its Arcana as a number", () => {
    const use = spec.row.find((f) => f.key === "use");
    expect(use?.type).toBe("object");
    const fields = use && use.type === "object" ? use.fields : [];
    expect(fields.map((f) => [f.key, f.type])).toEqual([
      ["hpDice", "text"],
      ["arcana", "number"],
    ]);
  });

  it("saves both seeds, a Use block an admin left half empty too", () => {
    for (const system of Object.values(SYSTEMS)) expect(potions.safeParse(system.potions).success, system.id).toBe(true);
    const edited = { potions: activeSystem.potions.potions.map((p) => ({ ...p, use: { hpDice: "" } })) };
    expect(potions.safeParse(edited).success).toBe(true);
  });
});
