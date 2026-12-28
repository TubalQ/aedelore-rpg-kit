import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, KEEPALIVE_MAX_BYTES } from "./client";

// A save sent while the page is hidden or closing uses keepalive, so
// the browser does not cut it off. Browsers refuse keepalive over 64 KiB, so a
// larger body goes the usual way.

let inits: RequestInit[];

beforeEach(() => {
  inits = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      inits.push(init ?? {});
      return new Response("{}", { status: 200 });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api keepalive", () => {
  it("sends a small body with keepalive", async () => {
    await api("/x", { method: "PUT", body: { notes: "short" }, keepalive: true });
    expect(inits[0].keepalive).toBe(true);
  });

  it("sends a body over the limit without keepalive", async () => {
    await api("/x", { method: "PUT", body: { notes: "å".repeat(KEEPALIVE_MAX_BYTES / 2 + 10) }, keepalive: true });
    expect(inits[0].keepalive).toBeUndefined();
  });

  it("leaves keepalive out unless asked", async () => {
    await api("/x", { method: "PUT", body: { notes: "short" } });
    expect(inits[0].keepalive).toBeUndefined();
  });
});

// A hanging connection used to leave the save waiting without
// end. With a timeout it fails like a dropped connection, and the autosave's
// retries take over.
describe("api timeout", () => {
  it("gives up on a request that is not answered in time", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      })),
    );
    await expect(api("/x", { method: "PUT", body: { notes: "x" }, timeoutMs: 20 })).rejects.toMatchObject({ name: "TimeoutError" });
  });

  it("sends no signal without a timeout", async () => {
    await api("/x", { method: "PUT", body: { notes: "x" } });
    expect(inits[0].signal).toBeUndefined();
  });
});
