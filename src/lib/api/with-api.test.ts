import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

// withApi makes the live game data the active system before every route,
// unless the route says it never reads it; and a failure to do so
// never fails the route.

const state = { calls: [] as string[], fail: false };
vi.mock("@/systems/load", () => ({
  activateLiveSystem: async () => {
    state.calls.push("activate");
    if (state.fail) throw new Error("down");
  },
}));
vi.mock("@/lib/auth/api-auth", () => ({ apiAuth: async () => null, sessionAuth: async () => null }));

const { withApi } = await import("./route-helpers");

const req = () => new NextRequest("http://localhost/api/x");
const ok = async (): Promise<NextResponse> => {
  state.calls.push("route");
  return NextResponse.json({ ok: true });
};

describe("withApi and the live game data", () => {
  beforeEach(() => {
    state.calls = [];
    state.fail = false;
  });

  it("makes the live system active before the route runs", async () => {
    const res = await withApi(ok)(req(), {});
    expect(res.status).toBe(200);
    expect(state.calls).toEqual(["activate", "route"]);
  });

  it("leaves it alone for a route that never reads the game data", async () => {
    await withApi(ok, { gameData: false })(req(), {});
    expect(state.calls).toEqual(["route"]);
  });

  it("runs the route anyway when the game data cannot be made active, and logs it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    state.fail = true;
    const res = await withApi(ok)(req(), {});
    expect(res.status).toBe(200);
    expect(state.calls).toEqual(["activate", "route"]);
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });
});
