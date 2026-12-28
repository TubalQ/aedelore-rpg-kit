import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getSystem, setSystem } from "@/systems/runtime";
import { VOID_STAGES } from "@/lib/domain/test-fixtures/void-stages";

// The DM's Void corruption action: a level above the live stages is refused
// with a code the sheet shows in the player's language; a delta goes to the
// query, which stops at the ends and refuses a lower step from the stage where
// the DM takes over. The database side is in
// src/lib/db/queries/void-corruption.db.test.ts.

const dmSetVoidCorruption = vi.fn();
const dmReleaseVoidCorruption = vi.fn();
vi.mock("@/lib/db/queries/characters", () => ({
  dmGiveXp: vi.fn(),
  dmResetXp: vi.fn(),
  dmGiveItem: vi.fn(),
  dmRemoveItem: vi.fn(),
  dmGiveEquipment: vi.fn(),
  dmRemoveEquipment: vi.fn(),
  dmSetLocks: vi.fn(),
  dmUpdateHp: vi.fn(),
  dmSetVoidCorruption: (...args: unknown[]) => dmSetVoidCorruption(...args),
  dmReleaseVoidCorruption: (...args: unknown[]) => dmReleaseVoidCorruption(...args),
  dmAdjustStats: vi.fn(),
  dmUpdateEquipmentHp: vi.fn(),
}));
vi.mock("@/lib/db/queries/campaigns", () => ({ detachOwnCharacter: vi.fn() }));
vi.mock("@/lib/auth/api-auth", () => ({
  apiAuth: vi.fn(async () => ({ user: { id: "dm-1", isAdmin: false } })),
  sessionAuth: vi.fn(),
}));
// The live game data has four stages here, the DM taking over at the last;
// a test sets a shorter list.
const bundled = getSystem();
let stages = VOID_STAGES;
vi.mock("@/systems/load", () => ({
  activateLiveSystem: vi.fn(async () => setSystem({ ...bundled, voidCorruption: { stages } })),
}));

const { POST } = await import("./route");

async function post(body: unknown): Promise<Response> {
  const req = new NextRequest("http://localhost/api/campaigns/7/characters/control", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return POST(req, { params: Promise.resolve({ id: "7" }) });
}

beforeEach(() => {
  stages = VOID_STAGES;
  dmSetVoidCorruption.mockReset();
  dmSetVoidCorruption.mockResolvedValue({ ok: true, character: { id: 3, data: { voidCorruption: 2 } } });
  dmReleaseVoidCorruption.mockReset();
  dmReleaseVoidCorruption.mockResolvedValue({ ok: true, character: { id: 3, data: { voidCorruption: 0 } } });
});

describe("POST control setVoidCorruption", () => {
  it("passes a level within the stages, with the number of stages as the top", async () => {
    const res = await post({ action: "setVoidCorruption", characterId: 3, level: 4 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: 3, data: { voidCorruption: 2 } });
    expect(dmSetVoidCorruption).toHaveBeenCalledWith(3, "dm-1", 7, { level: 4 }, stages);
  });

  it("passes a delta as it is: the query stops at the ends", async () => {
    await post({ action: "setVoidCorruption", characterId: 3, delta: -1 });
    expect(dmSetVoidCorruption).toHaveBeenCalledWith(3, "dm-1", 7, { delta: -1 }, stages);
  });

  it("refuses a lower step from the stage where the DM takes over with a code", async () => {
    dmSetVoidCorruption.mockResolvedValue({ ok: false, reason: "final_stage" });
    const res = await post({ action: "setVoidCorruption", characterId: 3, delta: -1 });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "voidCorruptionFinal" });
  });

  it("refuses a level above the live stages with a code", async () => {
    stages = stages.slice(0, 2);
    const res = await post({ action: "setVoidCorruption", characterId: 3, level: 3 });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "voidCorruptionRange", params: { max: 2 } });
    expect(dmSetVoidCorruption).not.toHaveBeenCalled();
  });

  it.each([
    [{ characterId: 3 }],
    [{ characterId: 3, level: 1, delta: 1 }],
    [{ characterId: 3, level: -1 }],
  ])("refuses %j", async (fields) => {
    const res = await post({ action: "setVoidCorruption", ...fields });
    expect(res.status).toBe(400);
    expect(dmSetVoidCorruption).not.toHaveBeenCalled();
  });

  it("answers 404 when the caller is not the campaign's DM", async () => {
    dmSetVoidCorruption.mockResolvedValue({ ok: false, reason: "not_found" });
    const res = await post({ action: "setVoidCorruption", characterId: 3, level: 1 });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "notDmOrNotFound" });
  });
});

// The DM releases the character from the Void, back to 0 from any stage,
// with an action of its own; lowering by steps from the last stage stays refused.
describe("POST control releaseVoidCorruption", () => {
  it("goes to its own query with the DM and the campaign, and answers the saved character", async () => {
    const res = await post({ action: "releaseVoidCorruption", characterId: 3 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: 3, data: { voidCorruption: 0 } });
    expect(dmReleaseVoidCorruption).toHaveBeenCalledWith(3, "dm-1", 7);
    expect(dmSetVoidCorruption).not.toHaveBeenCalled();
  });

  it("answers 404 when the caller is not the campaign's DM", async () => {
    dmReleaseVoidCorruption.mockResolvedValue({ ok: false, reason: "not_found" });
    const res = await post({ action: "releaseVoidCorruption", characterId: 3 });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "notDmOrNotFound" });
  });

  it.each([[{}], [{ characterId: 0 }], [{ characterId: "3" }]])("refuses %j", async (fields) => {
    const res = await post({ action: "releaseVoidCorruption", ...fields });
    expect(res.status).toBe(400);
    expect(dmReleaseVoidCorruption).not.toHaveBeenCalled();
  });
});
