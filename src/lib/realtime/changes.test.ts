import { describe, expect, it, vi } from "vitest";
import { CodedHttpError } from "@/lib/api/http-error";
import { keysFor } from "@/hooks/useCampaignLive";

// The hub's reads (route.test.ts and campaign-live.db.test.ts cover them).
vi.mock("@/lib/db/queries/campaign-live", () => ({ readCampaignChange: vi.fn() }));
const { claimStream, parseChange, STREAM_CAPS } = await import("./changes");

describe("live updates", () => {
  it("reads only our payloads", () => {
    expect(parseChange('{"t":"characters","c":12}')).toEqual({ t: "characters", c: 12 });
    expect(parseChange('{"t":"users","c":12}')).toBeNull();
    expect(parseChange('{"t":"characters","c":"12"}')).toBeNull();
    expect(parseChange("not json")).toBeNull();
  });

  it("refetches only what shows the changed table", () => {
    // Sessions too: a session shows its characters' current names and holders.
    expect(keysFor(7, ["characters"])).toEqual([["campaigns", 7, "characters"], ["campaigns", 7, "player-view"], ["characters"], ["sessions"]]);
    expect(keysFor(7, ["game_sessions", "characters"])).toEqual([
      ["campaigns", 7, "sessions"], ["campaigns", 7, "player-view"], ["sessions"], ["campaigns", 7, "characters"], ["characters"],
    ]);
    expect(keysFor(7, ["all"])).toEqual([["campaigns", 7], ["campaigns"], ["sessions"], ["characters"]]);
  });
});

describe("stream caps", () => {
  const refusal = (fn: () => unknown): { status: number; code: string } | null => {
    try {
      fn();
      return null;
    } catch (err) {
      if (err instanceof CodedHttpError) return { status: err.status, code: err.code };
      throw err;
    }
  };

  it("gives a place back once, however often a stream releases it", () => {
    const releases = Array.from({ length: STREAM_CAPS.perUser }, () => claimStream("u-1", () => {}));
    expect(refusal(() => claimStream("u-1", () => {}))).toEqual({ status: 429, code: "tooManyLiveStreams" });
    releases[0]();
    releases[0]();
    const again = claimStream("u-1", () => {});
    expect(refusal(() => claimStream("u-1", () => {}))).toEqual({ status: 429, code: "tooManyLiveStreams" });
    for (const release of [...releases, again]) release();
  });

  it("refuses with 503 above the total for the app", () => {
    const releases = Array.from({ length: STREAM_CAPS.total }, (_, i) => claimStream(`u-${i}`, () => {}));
    expect(refusal(() => claimStream("someone-else", () => {}))).toEqual({ status: 503, code: "liveUpdatesBusy" });
    releases.pop()?.();
    releases.push(claimStream("someone-else", () => {}));
    for (const release of releases) release();
  });
});
