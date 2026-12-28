import { describe, expect, it } from "vitest";
import { readTextUpTo } from "@/lib/api/read-body";

const encoder = new TextEncoder();

/** A chunked body (no Content-Length) of `chunk` repeated `times` times, or forever. */
function chunked(chunk: string, times = Infinity): { req: Request; pulls: () => number } {
  let pulled = 0;
  const bytes = encoder.encode(chunk);
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (pulled >= times) return controller.close();
      pulled++;
      controller.enqueue(bytes);
    },
  });
  // Node needs duplex for a streamed body; the DOM's RequestInit does not know it.
  const init: RequestInit & { duplex: "half" } = { method: "POST", body, duplex: "half" };
  const req = new Request("http://localhost/x", init);
  return { req, pulls: () => pulled };
}

describe("readTextUpTo", () => {
  it("reads a body within the limit, chunked or not", async () => {
    expect(await readTextUpTo(new Request("http://localhost/x", { method: "POST", body: "åäö" }), 6)).toBe("åäö");
    expect(await readTextUpTo(chunked("ab", 3).req, 6)).toBe("ababab");
    expect(await readTextUpTo(new Request("http://localhost/x"), 6)).toBe("");
  });

  it("counts bytes, not characters", async () => {
    expect(await readTextUpTo(new Request("http://localhost/x", { method: "POST", body: "åäö" }), 5)).toBeNull();
  });

  it("refuses a declared Content-Length over the limit before reading", async () => {
    const req = new Request("http://localhost/x", { method: "POST", body: "x", headers: { "content-length": "100" } });
    expect(await readTextUpTo(req, 10)).toBeNull();
  });

  it("stops reading an endless chunked body at the limit", async () => {
    const { req, pulls } = chunked("x".repeat(1024));
    expect(await readTextUpTo(req, 4 * 1024)).toBeNull();
    expect(pulls()).toBeLessThan(10);
  });
});
