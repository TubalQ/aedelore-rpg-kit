import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const setUiText = vi.hoisted(() => vi.fn(async (_data: unknown) => {}));
const session = async () => ({ user: { id: "1", isAdmin: true } });
vi.mock("@/lib/auth/api-auth", () => ({ apiAuth: session, sessionAuth: session }));
const getUiTextStrict = vi.hoisted(() => vi.fn(async (): Promise<unknown> => ({})));
// The lenient read too, so a route that still used it would answer, and the
// failure test would catch it rather than a missing mock export.
const getUiText = vi.hoisted(() => vi.fn(async (): Promise<unknown> => ({})));
vi.mock("@/lib/db/queries/ui-text", () => ({ getUiTextStrict, getUiText, setUiText }));

const { GET, PUT } = await import("./route");
const put = (body: unknown): Promise<Response> =>
  PUT(new NextRequest("http://localhost/api/ui-text", { method: "PUT", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), undefined);

beforeEach(() => {
  setUiText.mockClear();
  getUiText.mockClear();
  getUiTextStrict.mockReset();
  getUiTextStrict.mockImplementation(async () => ({}));
});

describe("GET /api/ui-text", () => {
  it("hands the editor the stored overrides", async () => {
    getUiTextStrict.mockImplementation(async () => ({ sv: { "common.save": "Spara" } }));
    const res = await GET(new NextRequest("http://localhost/api/ui-text"), undefined);
    expect(res.status).toBe(200);
    expect((await res.json()).overrides).toEqual({ sv: { "common.save": "Spara" } });
  });

  it("fails when the overrides cannot be read, never an empty set the next save would store", async () => {
    getUiTextStrict.mockImplementation(async () => {
      throw new Error("connection terminated");
    });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await GET(new NextRequest("http://localhost/api/ui-text"), undefined);
    err.mockRestore();
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(await res.json()).not.toHaveProperty("overrides");
    expect(getUiText).not.toHaveBeenCalled();
  });
});

describe("PUT /api/ui-text", () => {
  it("keeps the known keys' texts in every language", async () => {
    expect((await put({ sv: { "common.save": " Spara " }, en: { "no.such.key": "x" }, es: { "common.save": "Guardar", "common.cancel": "" } })).status).toBe(200);
    expect(setUiText.mock.calls).toEqual([[{ sv: { "common.save": "Spara" }, es: { "common.save": "Guardar" } }]]);
  });

  it("refuses a language the app does not have", async () => {
    expect((await put({ xx: { "common.save": "x" } })).status).toBe(400);
    expect(setUiText).not.toHaveBeenCalled();
  });
});
