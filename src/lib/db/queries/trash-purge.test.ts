import { afterEach, describe, expect, it, vi } from "vitest";

// The purge deletes for good by the trash period that is set. When the
// settings cannot be read, it deletes nothing: the default period can be
// shorter than the one set, and would delete what users can still restore.

const state = vi.hoisted(() => ({ selects: 0, deletes: 0 }));
vi.mock("@/lib/db/queries/app-settings", () => ({
  getSettingsStrict: async () => {
    throw new Error("connection reset");
  },
}));
vi.mock("@/lib/db/client", () => ({
  db: {
    select: () => {
      state.selects += 1;
      throw new Error("the purge read the trash without a period");
    },
  },
}));
const remove = async (): Promise<null> => {
  state.deletes += 1;
  return null;
};
vi.mock("@/lib/db/queries/campaigns", () => ({ permanentDeleteCampaign: remove }));
vi.mock("@/lib/db/queries/characters", () => ({ permanentDeleteCharacter: remove }));
vi.mock("@/lib/db/queries/sessions", () => ({ permanentDeleteSession: remove }));

const { purgeTrash, purgeTrashHourly } = await import("./trash-purge");

afterEach(() => vi.restoreAllMocks());

describe("the trash purge when the settings cannot be read", () => {
  it("throws and neither reads nor deletes anything", async () => {
    await expect(purgeTrash()).rejects.toThrow("connection reset");
    expect(state.selects).toBe(0);
    expect(state.deletes).toBe(0);
  });

  it("skips the hourly run and logs it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await purgeTrashHourly();
    expect(log).toHaveBeenCalledWith("[trash] purge failed", expect.anything());
    expect(state.selects).toBe(0);
    expect(state.deletes).toBe(0);
  });
});
