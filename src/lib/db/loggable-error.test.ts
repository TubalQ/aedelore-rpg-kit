import { inspect } from "node:util";
import { DrizzleQueryError } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/api-auth", () => ({ apiAuth: async () => null, sessionAuth: async () => null }));

// A failed database call is logged with the Postgres code, constraint,
// table and message and where it failed, never with the query's parameters
// (Drizzle puts them in its message and stack) or Postgres' detail (which
// quotes the refused row). The shapes are the ones drizzle-orm and
// postgres.js throw; loggable-error.db.test.ts does the same against a real
// database.

const SECRET = "the duke is the traitor";

/** A Postgres error as postgres.js builds it: the server's fields copied onto an Error. */
function postgresError(fields: Record<string, string>): Error {
  return Object.assign(new Error(fields.message), { name: "PostgresError", severity: "ERROR", ...fields });
}

const checkViolation = (): DrizzleQueryError =>
  new DrizzleQueryError(
    'update "characters" set "data" = $1, "xp_spent" = $2 where "characters"."id" = $3',
    [JSON.stringify({ notes: SECRET }), 99, 7],
    postgresError({
      code: "23514",
      message: 'new row for relation "characters" violates check constraint "characters_xp_check"',
      detail: `Failing row contains (7, {"notes": "${SECRET}"}, 10, 99).`,
      table_name: "characters",
      constraint_name: "characters_xp_check",
    }),
  );

describe("loggableError", async () => {
  const { loggableError } = await import("./loggable-error");

  it("keeps the code, constraint, table, message and frames of a database error, and nothing of its values", () => {
    const logged = loggableError(checkViolation());
    expect(logged).toEqual({
      code: "23514",
      constraint: "characters_xp_check",
      table: "characters",
      message: 'new row for relation "characters" violates check constraint "characters_xp_check"',
      at: expect.arrayContaining([expect.stringMatching(/^at /)]),
    });
    expect(inspect(logged, { depth: 5 })).not.toContain(SECRET);
    expect(inspect(logged, { depth: 5 })).not.toContain("Failing row");
  });

  it("leaves out the message of a data exception, which quotes the value", () => {
    const err = new DrizzleQueryError("select $1::int", [SECRET], postgresError({ code: "22P02", message: `invalid input syntax for type integer: "${SECRET}"` }));
    expect(loggableError(err)).toMatchObject({ code: "22P02", message: undefined });
    expect(inspect(loggableError(err))).not.toContain(SECRET);
  });

  it("logs the driver's error for a query that never reached Postgres", () => {
    const lost = Object.assign(new Error("write CONNECTION_CLOSED db:5432"), { code: "CONNECTION_CLOSED" });
    const logged = loggableError(new DrizzleQueryError("select $1", [SECRET], lost));
    expect(logged).toMatchObject({ code: "CONNECTION_CLOSED", message: "write CONNECTION_CLOSED db:5432" });
    expect(inspect(logged)).not.toContain(SECRET);
  });

  it("takes no frame from a parameter that looks like one", () => {
    const err = new DrizzleQueryError("select $1", [`x\n    at ${SECRET}`], postgresError({ code: "57014", message: "canceling statement due to statement timeout" }));
    expect(inspect(loggableError(err))).not.toContain(SECRET);
  });

  it("finds the database error under another error, and passes any other error on as it is", () => {
    const wrapped = Object.assign(new Error("save failed"), { cause: checkViolation() });
    expect(loggableError(wrapped)).toMatchObject({ code: "23514", constraint: "characters_xp_check" });
    const bug = new TypeError("x is undefined");
    expect(loggableError(bug)).toBe(bug);
  });

  it("is what withApi logs for a 500", async () => {
    const { errorResponse } = await import("@/lib/api/route-helpers");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(errorResponse(checkViolation(), "PUT /api/characters/7").status).toBe(500);
    expect(spy).toHaveBeenCalledOnce();
    const line = spy.mock.calls[0].map((arg) => inspect(arg, { depth: 5 })).join(" ");
    spy.mockRestore();
    expect(line).toContain("characters_xp_check");
    expect(line).not.toContain(SECRET);
    expect(line).not.toContain("params");
  });
});
