import { beforeEach, describe, expect, it, vi } from "vitest";

// What an MCP bearer token is good for. It stands for the user in play,
// never as an admin, and not for deleting the account or changing its password.

const cookie = vi.hoisted(() => ({ session: null as { user: { id: string; isAdmin?: boolean } } | null }));
const bearer = vi.hoisted(() => ({ session: null as { user: { id: string; isAdmin: false } } | null }));

vi.mock("@/lib/auth/config", () => ({ auth: async () => cookie.session }));
vi.mock("@/lib/auth/bearer", () => ({ bearerAuth: async () => bearer.session }));

describe("who an API request is", async () => {
  const { apiAuth, sessionAuth } = await import("./api-auth");
  const { requireApiUser, requireSessionUser } = await import("@/lib/api/route-helpers");

  beforeEach(() => {
    cookie.session = null;
    bearer.session = null;
  });

  it("a browser session keeps its admin flag", async () => {
    cookie.session = { user: { id: "u1", isAdmin: true } };
    expect(await requireApiUser()).toEqual({ id: "u1", isAdmin: true });
    expect(await requireSessionUser()).toEqual({ id: "u1", isAdmin: true });
  });

  it("a bearer token is the user, without admin", async () => {
    bearer.session = { user: { id: "u1", isAdmin: false } };
    expect((await apiAuth())?.user).toEqual({ id: "u1", isAdmin: false });
    expect(await requireApiUser()).toEqual({ id: "u1", isAdmin: false });
  });

  it("a bearer token is not a browser session", async () => {
    bearer.session = { user: { id: "u1", isAdmin: false } };
    expect(await sessionAuth()).toBeNull();
    await expect(requireSessionUser()).rejects.toMatchObject({ status: 401 });
  });

  it("no session at all is 401", async () => {
    await expect(requireApiUser()).rejects.toMatchObject({ status: 401 });
  });
});
