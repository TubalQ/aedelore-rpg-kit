import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// GET /api/system-admin/sources: where each kind is read from, for the admin only.

const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null }));
vi.mock("@/lib/auth/api-auth", () => ({
  apiAuth: async () => (who.user ? { user: who.user } : null),
  sessionAuth: async () => null,
}));
const kinds = [{ kind: "voidCorruption", source: "seed", reason: "missing", issues: [] }];
vi.mock("@/systems/load", () => ({ kindSources: async () => kinds, activateLiveSystem: async () => {} }));

const { GET } = await import("./route");
const get = (): Promise<Response> => GET(new NextRequest("http://test/api/system-admin/sources"), undefined);

beforeEach(() => {
  who.user = null;
});

describe("GET /api/system-admin/sources", () => {
  it("answers the admin with every kind's source", async () => {
    who.user = { id: "1", isAdmin: true };
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ kinds });
  });

  it("refuses a player, and anyone signed out", async () => {
    who.user = { id: "2", isAdmin: false };
    expect((await get()).status).toBe(403);
    who.user = null;
    expect((await get()).status).toBe(401);
  });
});
