import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The health check answers the reverse proxy with only whether the database
// answers, and a direct caller (the container's health check, a deploy tool or monitor) with the
// database, live updates and the uploads tree. The status is 503 only when the
// database or live updates fail, since the container is restarted on it, and
// an unreadable uploads tree shows as ok false with 200.

const execute = vi.fn<() => Promise<unknown>>();
const liveUpdatesAnswer = vi.fn<(notify: (channel: string, payload: string) => Promise<unknown>, timeoutMs: number) => Promise<boolean>>();
vi.mock("@/lib/db/client", () => ({ db: { execute } }));
vi.mock("@/lib/realtime/changes", () => ({ liveUpdatesAnswer }));

const withUploads = mkdtempSync(join(tmpdir(), "health-route-"));
mkdirSync(join(withUploads, "public", "uploads"), { recursive: true });
const withoutUploads = mkdtempSync(join(tmpdir(), "health-route-none-"));
const cwd = vi.spyOn(process, "cwd");
const { GET } = await import("./route");

afterAll(() => {
  rmSync(withUploads, { recursive: true, force: true });
  rmSync(withoutUploads, { recursive: true, force: true });
});

beforeEach(() => {
  execute.mockReset().mockResolvedValue([]);
  liveUpdatesAnswer.mockReset().mockResolvedValue(true);
  cwd.mockReturnValue(withUploads);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.useRealTimers());

const throughProxy = (): NextRequest => new NextRequest("http://localhost/api/health", { headers: { "x-real-ip": "203.0.113.7" } });
const direct = (): NextRequest => new NextRequest("http://127.0.0.1:3002/api/health");

async function answer(req: NextRequest): Promise<{ status: number; body: unknown }> {
  const res = await GET(req);
  return { status: res.status, body: await res.json() };
}

describe("GET /api/health through the reverse proxy", () => {
  it("says only whether the database answers, and checks nothing else", async () => {
    cwd.mockReturnValue(withoutUploads);
    expect(await answer(throughProxy())).toEqual({ status: 200, body: { ok: true } });
    expect(execute).toHaveBeenCalledTimes(1);
    expect(liveUpdatesAnswer).not.toHaveBeenCalled();
  });

  it("answers 503 when the database fails", async () => {
    execute.mockRejectedValue(new Error("connect ECONNREFUSED"));
    expect(await answer(throughProxy())).toEqual({ status: 503, body: { ok: false } });
  });
});

describe("GET /api/health for a direct caller", () => {
  it("checks the database, live updates and the uploads tree", async () => {
    expect(await answer(direct())).toEqual({
      status: 200,
      body: { ok: true, checks: { database: true, liveUpdates: true, uploads: true } },
    });
    expect(liveUpdatesAnswer).toHaveBeenCalledTimes(1);
  });

  it("sends the probe's notification through the app's pool", async () => {
    await GET(direct());
    const [notify] = liveUpdatesAnswer.mock.calls[0];
    execute.mockClear();
    await notify("aedelore_changes", '{"probe":"x"}');
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("names the uploads when the tree cannot be read, and still answers 200 so the container is not restarted", async () => {
    cwd.mockReturnValue(withoutUploads);
    expect(await answer(direct())).toEqual({
      status: 200,
      body: { ok: false, checks: { database: true, liveUpdates: true, uploads: false } },
    });
    expect(console.error).toHaveBeenCalledWith("[health] uploads failed:", expect.stringContaining("ENOENT"));
  });

  it("answers 503 when the database fails, also with the uploads unreadable", async () => {
    cwd.mockReturnValue(withoutUploads);
    execute.mockRejectedValue(new Error("connect ECONNREFUSED"));
    expect(await answer(direct())).toEqual({
      status: 503,
      body: { ok: false, checks: { database: false, liveUpdates: true, uploads: false } },
    });
  });

  it("answers 503 when no notification comes back", async () => {
    liveUpdatesAnswer.mockResolvedValue(false);
    expect(await answer(direct())).toEqual({
      status: 503,
      body: { ok: false, checks: { database: true, liveUpdates: false, uploads: true } },
    });
  });

  it("answers 503 when the live updates cannot start", async () => {
    liveUpdatesAnswer.mockRejectedValue(new Error("connect ECONNREFUSED"));
    const { status, body } = await answer(direct());
    expect(status).toBe(503);
    expect(body).toMatchObject({ checks: { liveUpdates: false } });
  });

  it("gives up on a database that does not answer within 3 seconds", async () => {
    vi.useFakeTimers();
    execute.mockReturnValue(new Promise(() => {}));
    const pending = answer(direct());
    await vi.advanceTimersByTimeAsync(3000);
    // The uploads check is real file access, which a busy machine may not
    // finish before the fake 3 s have run: it is not what this test is about.
    expect(await pending).toMatchObject({
      status: 503,
      body: { ok: false, checks: { database: false, liveUpdates: true } },
    });
  });
});
