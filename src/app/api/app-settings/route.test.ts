import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = async () => ({ user: { id: "1", isAdmin: true } });
vi.mock("@/lib/auth/api-auth", () => ({ apiAuth: session, sessionAuth: session }));
const getSettingsStrict = vi.hoisted(() => vi.fn(async (): Promise<unknown> => ({})));
const getSettings = vi.hoisted(() => vi.fn(async (): Promise<unknown> => ({ analyticsId: null })));
vi.mock("@/lib/db/queries/app-settings", () => ({ getSettingsStrict, getSettings, setSettings: vi.fn() }));

const { GET } = await import("./route");
const get = (): Promise<Response> => GET(new NextRequest("http://localhost/api/app-settings"), undefined);

beforeEach(() => {
  getSettingsStrict.mockReset();
  getSettings.mockClear();
});

describe("GET /api/app-settings", () => {
  it("fails when the settings cannot be read, never the defaults as if stored", async () => {
    getSettingsStrict.mockImplementation(async () => {
      throw new Error("connection terminated");
    });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await get();
    err.mockRestore();
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(getSettings).not.toHaveBeenCalled();
  });

  it("hands the admin the stored settings", async () => {
    getSettingsStrict.mockImplementation(async () => ({ analyticsId: "x" }));
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ analyticsId: "x" });
  });
});
