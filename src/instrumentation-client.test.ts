import { afterEach, describe, expect, it, vi } from "vitest";

// Zod must never reach for eval in the browser: the CSP has no 'unsafe-eval'
// (src/lib/csp/policy.ts). Each test file runs in its own module graph, so the
// global zod config here starts clean.

afterEach(() => {
  vi.restoreAllMocks();
});

describe("instrumentation-client", () => {
  it("puts zod in jitless mode, so parsing objects never builds a Function", async () => {
    await import("@/instrumentation-client");
    const { z } = await import("zod");
    expect(z.config().jitless).toBe(true);

    const makeFunction = vi.spyOn(globalThis, "Function");
    const schema = z.object({ name: z.string(), hp: z.number().default(0), tags: z.array(z.string()) });
    for (let i = 0; i < 3; i++) {
      expect(schema.parse({ name: "Ash", tags: ["a"] })).toEqual({ name: "Ash", hp: 0, tags: ["a"] });
    }
    expect(makeFunction).not.toHaveBeenCalled();
  });
});
