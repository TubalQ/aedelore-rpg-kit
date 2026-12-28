import { describe, expect, it } from "vitest";
import { SEED_CREATURES } from "@/systems";
import { creatures, creaturesWrite } from "@/lib/schemas/system-data";
import { creatureBandIssues, findTier } from "@/lib/domain/creatures";

// Every system's creatures seed saves again unchanged and opens in the editor
// without a warning.

describe.each(Object.keys(SEED_CREATURES))("creatures seed of system %s", (id) => {
  it("saves again unchanged and reads back as it is", async () => {
    const seed = await SEED_CREATURES[id]();
    expect(creaturesWrite.safeParse(seed).success).toBe(true);
    expect(creatures.parse(seed)).toEqual(seed);
  });

  it("opens in the editor without a warning: HP, armor HP and ATK inside their bands, victory where HP has no cap", async () => {
    const seed = creatures.parse(await SEED_CREATURES[id]());
    const warnings = seed.creatures.flatMap((c) =>
      creatureBandIssues(c, findTier(seed, c.tier))
        .filter((i) => i.severity === "warning")
        .map((i) => `${c.name}: ${i.message}`),
    );
    expect(warnings).toEqual([]);
  });
});
