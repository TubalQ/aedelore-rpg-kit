import { describe, expect, it, vi } from "vitest";

// activateLiveSystem (run by withApi before every route): a read of the
// stored game data that fails leaves the system active before, so one failed
// read does not swap the bundled seed in under the requests running on the
// live data.

const state = { fail: false };
vi.mock("@/lib/db/queries/system-data", () => ({
  getStoredKinds: async () => {
    if (state.fail) throw new Error("down");
    return new Map<string, unknown>();
  },
  getStoredTexts: async () => ({}),
  getKind: async () => undefined,
  bundledKind: () => undefined,
}));

const { activateLiveSystem } = await import("./load");
const { getSystem, setSystem } = await import("./runtime");

describe("activateLiveSystem when the stored game data cannot be read", () => {
  it("keeps the system active before, and logs the failure", async () => {
    const live = { ...getSystem(), name: "Live" };
    setSystem(live);
    state.fail = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await activateLiveSystem();
    expect(getSystem()).toBe(live);
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });

  it("makes the stored system active when the read works", async () => {
    setSystem({ ...getSystem(), name: "Old" });
    state.fail = false;
    await activateLiveSystem();
    expect(getSystem().name).not.toBe("Old");
  });
});
