import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/api-auth", () => ({ apiAuth: async () => null, sessionAuth: async () => null }));

// Request bodies have a ceiling.

describe("readJson", async () => {
  const { readJson } = await import("./route-helpers");
  const post = (body: string, headers: Record<string, string> = {}) => new Request("http://x/api", { method: "POST", body, headers });

  it("reads an ordinary body", async () => {
    expect(await readJson(post('{"name":"Aria"}'))).toEqual({ name: "Aria" });
  });

  it("refuses a body that declares more than 2 MB without reading it", async () => {
    await expect(readJson(post("{}", { "content-length": String(3 * 1024 * 1024) }))).rejects.toMatchObject({ status: 413 });
  });

  it("refuses a body over 2 MB that declared no length", async () => {
    const big = JSON.stringify({ notes: "x".repeat(2 * 1024 * 1024 + 10) });
    await expect(readJson(post(big))).rejects.toMatchObject({ status: 413 });
  });

  it("answers 400 for malformed JSON", async () => {
    await expect(readJson(post("{nope"))).rejects.toMatchObject({ status: 400 });
  });
});
