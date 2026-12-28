import { describe, expect, it, vi } from "vitest";
import { RACES } from "@/lib/domain/races";
import { activeSystem } from "@/systems";
import { appKinds, publicSystem } from "@/systems/runtime";

// A name that is also an Object.prototype member is not a race.
describe("live records", () => {
  it("only answer with the system's own entries", () => {
    expect(RACES["constructor"]).toBeUndefined();
    expect(RACES["toString"]).toBeUndefined();
    expect("constructor" in RACES).toBe(false);
  });
});

// The browser gets the system in two parts: every page the public part
// (SystemProvider), the signed-in app the kinds too (AppSystemProvider), and
// never the landing page.
describe("the system in the browser", () => {
  /** A runtime holder as a browser tab has it: no seed, nothing hydrated yet. */
  async function browserRuntime(): Promise<typeof import("@/systems/runtime")> {
    vi.resetModules();
    return import("@/systems/runtime");
  }

  it("sends no landing page in either part, and the parts make the system", () => {
    const shown = publicSystem(activeSystem);
    const kinds = appKinds(activeSystem);
    expect(Object.keys(shown).sort()).toEqual(["id", "name", "palettes", "texts", "theme"]);
    expect("landing" in kinds).toBe(false);
    // The seed has no texts of its own; every other kind is in one part.
    expect(Object.keys({ ...shown, ...kinds }).sort()).toEqual([...Object.keys(activeSystem), "texts"].filter((k) => k !== "landing").sort());
  });

  it("on a public page holds the public part only, and says so when a kind is read", async () => {
    const runtime = await browserRuntime();
    runtime.hydratePublicSystem({ ...publicSystem(activeSystem), texts: { races: { es: { Dwarf: "Enano" } } } });
    expect(runtime.getPublicSystem().theme).toBe(activeSystem.theme);
    expect(runtime.activeTexts("races")).toEqual({ es: { Dwarf: "Enano" } });
    expect(() => runtime.getSystem()).toThrow(/kinds are not here/);
  });

  it("keeps the kinds and the languages it has when a later page sends only its public part", async () => {
    const runtime = await browserRuntime();
    runtime.hydratePublicSystem({ ...publicSystem(activeSystem), texts: { races: { es: { Dwarf: "Enano" } } } });
    runtime.hydrateAppKinds(appKinds(activeSystem));
    expect(runtime.getSystem().races).toBe(activeSystem.races);
    runtime.hydratePublicSystem({ ...publicSystem(activeSystem), texts: {} });
    expect(runtime.getSystem().races).toBe(activeSystem.races);
    expect(runtime.activeTexts("races")).toEqual({ es: { Dwarf: "Enano" } });
  });

  it("takes only the public part from a provider handed more", async () => {
    const runtime = await browserRuntime();
    runtime.hydratePublicSystem(activeSystem);
    expect("landing" in runtime.getPublicSystem()).toBe(false);
    expect("races" in runtime.getPublicSystem()).toBe(false);
    expect(() => runtime.getSystem()).toThrow(/kinds are not here/);
  });
});
