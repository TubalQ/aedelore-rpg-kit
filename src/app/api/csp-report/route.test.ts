import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/csp-report/route";

// The route never authenticates; route-helpers only drags NextAuth in.
vi.mock("@/lib/auth/api-auth", () => ({ apiAuth: async () => null, sessionAuth: async () => null }));

let ipCounter = 0;
/** Each test gets its own IP so the per-IP budget of one does not leak into another. */
function freshIp(): string {
  ipCounter++;
  return `198.51.100.${ipCounter}`;
}

function report(body: string, ip: string, type = "application/csp-report"): NextRequest {
  return new NextRequest("http://localhost/api/csp-report", {
    method: "POST",
    body,
    headers: { "content-type": type, "x-real-ip": ip },
  });
}

const LEGACY = JSON.stringify({
  "csp-report": {
    "document-uri": "https://app.example.com/login?callbackUrl=%2Fdashboard",
    "effective-directive": "script-src-elem",
    "blocked-uri": "inline",
    disposition: "report",
  },
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/csp-report", () => {
  it("logs one short line per violation, without the query string", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await POST(report(LEGACY, freshIp()), undefined);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, logged: 1 });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toBe("[csp] report script-src-elem blocked=inline page=/login");
  });

  it("accepts the Reporting API's batches", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const body = JSON.stringify([{ type: "csp-violation", url: "https://aedelore.nu/wiki", body: { effectiveDirective: "img-src", blockedURL: "https://x.example/a.png", disposition: "enforce" } }]);
    const res = await POST(report(body, freshIp(), "application/reports+json"), undefined);
    expect(res.status).toBe(200);
    expect(warn.mock.calls[0][0]).toBe("[csp] enforce img-src blocked=https://x.example/a.png page=/wiki");
  });

  it("refuses what is not a report with 400 and logs nothing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await POST(report("{not json", freshIp()), undefined)).status).toBe(400);
    expect((await POST(report(JSON.stringify({ a: 1 }), freshIp()), undefined)).status).toBe(400);
    expect(warn).not.toHaveBeenCalled();
  });

  it("refuses a body over 64 kB with 413", async () => {
    const big = JSON.stringify({ "csp-report": { "blocked-uri": "x".repeat(70 * 1024) } });
    expect((await POST(report(big, freshIp()), undefined)).status).toBe(413);
  });

  it("refuses a chunked body without Content-Length with 413, and stops reading it", async () => {
    let pulled = 0;
    const chunk = new TextEncoder().encode("x".repeat(16 * 1024));
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(chunk);
      },
    });
    const req = new NextRequest("http://localhost/api/csp-report", {
      method: "POST",
      body,
      duplex: "half",
      headers: { "content-type": "application/csp-report", "x-real-ip": freshIp() },
    });
    expect(req.headers.get("content-length")).toBeNull();
    expect((await POST(req, undefined)).status).toBe(413);
    // 64 kB is five chunks of 16 kB; the endless stream is dropped right after.
    expect(pulled).toBeLessThan(10);
  });

  it("answers 429 after 20 reports a minute from one IP", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const ip = freshIp();
    for (let i = 0; i < 20; i++) {
      expect((await POST(report(LEGACY, ip), undefined)).status).toBe(200);
    }
    expect((await POST(report(LEGACY, ip), undefined)).status).toBe(429);
    expect((await POST(report(LEGACY, freshIp()), undefined)).status).toBe(200);
  });
});
