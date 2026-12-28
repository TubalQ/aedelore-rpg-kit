import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("@/lib/auth/api-auth", () => ({ apiAuth: async () => null, sessionAuth: async () => null }));

// A malformed value is the caller's fault (400), a taken name is a
// conflict (409), and a CHECK violation is a server error that is logged (500):
// the values it guards are validated before the database. drizzle wraps the
// driver error as `cause`. Each answer a player can meet carries a code with
// the English text it had before (rule 4), which the MCP reads.

describe("errorResponse", async () => {
  const { CodedHttpError, errorResponse, parseId, requireApiUser } = await import("./route-helpers");
  const wrapped = (code: string) => Object.assign(new Error("Failed query"), { cause: Object.assign(new Error("pg"), { code }) });

  it("answers 400 for a malformed value", async () => {
    const res = errorResponse(wrapped("22P02"), "test");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid value", code: "invalidValue" });
  });

  it("answers 500 and logs when a CHECK constraint refuses the row", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(errorResponse(wrapped("23514"), "test").status).toBe(500);
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();
  });

  it("answers 409 for a unique violation", async () => {
    const res = errorResponse(wrapped("23505"), "test");
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "Already exists: something live already uses that name or address", code: "alreadyExists" });
  });

  it("answers 500 for an unknown failure", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = errorResponse(new Error("boom"), "test");
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Internal server error", code: "internalError" });
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();
  });

  it("answers 401 with a code to a caller who is not signed in", async () => {
    const refused = await requireApiUser().catch((e: unknown) => e);
    expect(await errorResponse(refused, "test").json()).toEqual({ error: "Unauthorized", code: "unauthorized" });
  });

  it("names the id in the address that is not one", async () => {
    let refused: unknown = null;
    try {
      parseId("abc", "stash id");
    } catch (e) {
      refused = e;
    }
    expect(await errorResponse(refused, "test").json()).toEqual({ error: "Invalid stash id", code: "invalidId", params: { label: "stash id" } });
  });

  it("sends a coded error's details along, as an uncoded one's", async () => {
    const res = errorResponse(new CodedHttpError(400, "invalidField", { field: "race" }, { valid: ["Human"] }), "test");
    expect(await res.json()).toEqual({ error: "Validation failed", code: "invalidField", params: { field: "race" }, details: { valid: ["Human"] } });
  });
});

describe("validationError", async () => {
  const { errorResponse, validationError } = await import("./route-helpers");
  const Schema = z.object({ amount: z.number().positive(), item: z.object({ name: z.string().min(1) }).optional() });
  const body = async (input: unknown) => {
    const parsed = Schema.safeParse(input);
    if (parsed.success) throw new Error("expected a refusal");
    return (await errorResponse(validationError(parsed.error), "test").json()) as Record<string, unknown>;
  };

  it("keeps the English text and Zod's details for the MCP, and names the first field for the page", async () => {
    const res = await body({ amount: -5 });
    expect(res).toMatchObject({ error: "Validation failed", code: "invalidField", params: { field: "amount" } });
    expect(res.details).toMatchObject({ fieldErrors: { amount: [expect.any(String)] } });
  });

  it("names a nested field by its path", async () => {
    expect(await body({ amount: 1, item: { name: "" } })).toMatchObject({ code: "invalidField", params: { field: "item.name" } });
  });

  it("has a code without a field when the whole body is wrong", async () => {
    const res = await body([]);
    expect(res).toMatchObject({ error: "Validation failed", code: "validationFailed" });
    expect(res).not.toHaveProperty("params");
  });
});
