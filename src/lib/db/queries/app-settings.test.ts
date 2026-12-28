import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A settings read that fails gives the defaults to the pages (logged), and
// throws for the strict read the trash purge uses, so a failed read never
// becomes a shorter trash period.

const db = vi.hoisted(() => ({ rows: [] as Array<{ data: unknown }>, fail: false }));
vi.mock("@/lib/db/client", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => {
            if (db.fail) throw new Error("connection reset");
            return db.rows;
          },
        }),
      }),
    }),
  },
}));

const { getSettings, getSettingsStrict, DEFAULT_LIMITS } = await import("./app-settings");

beforeEach(() => {
  db.rows = [{ data: { limits: { trashDays: 90 } } }];
  db.fail = false;
});
afterEach(() => vi.restoreAllMocks());

describe("getSettingsStrict", () => {
  it("merges the stored row over the defaults, per limit", async () => {
    const settings = await getSettingsStrict();
    expect(settings.limits).toEqual({ ...DEFAULT_LIMITS, trashDays: 90 });
    expect(settings.analyticsId).toBeNull();
  });

  it("gives the defaults when there is no row, since nothing is set yet", async () => {
    db.rows = [];
    expect((await getSettingsStrict()).limits).toEqual(DEFAULT_LIMITS);
  });

  it("throws when the row cannot be read, instead of handing back the defaults", async () => {
    db.fail = true;
    await expect(getSettingsStrict()).rejects.toThrow("connection reset");
  });
});

describe("getSettings", () => {
  it("reads the stored row", async () => {
    expect((await getSettings()).limits.trashDays).toBe(90);
  });

  it("gives the defaults when the row cannot be read, and logs why", async () => {
    db.fail = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await getSettings()).limits).toEqual(DEFAULT_LIMITS);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toContain("[app-settings]");
  });
});
