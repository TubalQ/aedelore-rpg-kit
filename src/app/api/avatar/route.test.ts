import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { avatarUrl, AVATAR_RENDER_VERSION } from "@/lib/avatar/styles";
import { renderAvatar } from "@/lib/avatar/render";

const getKind = vi.fn();
vi.mock("@/lib/db/queries/system-data", () => ({ getKind: (kind: string) => getKind(kind) }));
vi.mock("@/lib/auth/api-auth", () => ({ apiAuth: vi.fn(), sessionAuth: vi.fn() }));

const { GET } = await import("./route");

async function get(path: string): Promise<Response> {
  return GET(new NextRequest(`http://localhost${path}`), undefined);
}

beforeEach(() => {
  getKind.mockReset();
  getKind.mockResolvedValue({ avatarStyle: "bottts" });
});

describe("GET /api/avatar", () => {
  it("draws the style in the URL and caches it for good", async () => {
    const res = await get(avatarUrl("Arannis", "micah"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("image/svg+xml");
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    // Opened on its own the SVG is a document: sandboxed, no script.
    expect(res.headers.get("Content-Security-Policy")).toMatch(/default-src 'none'.*sandbox/);
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Cross-Origin-Resource-Policy")).toBe("same-site");
    expect(await res.text()).toBe(renderAvatar("micah", "Arannis"));
    expect(getKind).not.toHaveBeenCalled();
  });

  it("uses the theme's style for an old URL without style, and does not let it be cached", async () => {
    const res = await get("/api/avatar?seed=Arannis");
    expect(res.headers.get("Cache-Control")).toBe("no-cache");
    expect(await res.text()).toBe(renderAvatar("bottts", "Arannis"));
  });

  it("does not cache a URL from another render version", async () => {
    const res = await get(`/api/avatar?seed=Arannis&style=micah&v=${AVATAR_RENDER_VERSION}0`);
    expect(res.headers.get("Cache-Control")).toBe("no-cache");
  });

  it("falls back to the default style for an unknown one", async () => {
    getKind.mockResolvedValue({ avatarStyle: "no-such-style" });
    const res = await get("/api/avatar?seed=Arannis&style=constructor");
    expect(await res.text()).toBe(renderAvatar("adventurer", "Arannis"));
  });
});
