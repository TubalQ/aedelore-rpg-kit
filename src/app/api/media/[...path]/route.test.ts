import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// An upload opened on its own is a document on the app's origin. The
// route serves raster images only, sandboxed, without type sniffing, and only
// to pages on the app's own site.

const root = mkdtempSync(join(tmpdir(), "media-route-"));
mkdirSync(join(root, "public", "uploads", "wiki"), { recursive: true });
writeFileSync(join(root, "public", "uploads", "wiki", "map.webp"), Buffer.from("RIFF0000WEBP"));
writeFileSync(join(root, "public", "uploads", "wiki", "evil.svg"), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
vi.spyOn(process, "cwd").mockReturnValue(root);
vi.mock("@/lib/auth/api-auth", () => ({ apiAuth: vi.fn(), sessionAuth: vi.fn() }));
const { GET } = await import("./route");

afterAll(() => rmSync(root, { recursive: true, force: true }));

async function get(...path: string[]): Promise<Response> {
  return GET(new NextRequest(`http://localhost/api/media/${path.join("/")}`), { params: Promise.resolve({ path }) });
}

describe("GET /api/media", () => {
  it("serves an image sandboxed, with its type, no sniffing and to its own site only", async () => {
    const res = await get("wiki", "map.webp");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("cross-origin-resource-policy")).toBe("same-site");
    const policy = res.headers.get("content-security-policy") ?? "";
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("sandbox");
    expect(policy).not.toContain("script-src");
  });

  it("does not serve an SVG, which can carry script", async () => {
    const res = await get("wiki", "evil.svg");
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain("<script>");
  });

  it("still refuses a path out of the uploads tree", async () => {
    expect((await get("..", "..", "package.json")).status).toBe(400);
  });
});
