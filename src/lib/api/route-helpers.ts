import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { apiAuth, sessionAuth } from "@/lib/auth/api-auth";
import { apiErrorBody, type ApiErrorCode, type ApiErrorParams } from "@/lib/api/error-codes";
import { loggableError } from "@/lib/db/loggable-error";
// The bundled seed is the game data a route reads until withApi has made the
// live system active, or when that fails (no database client in it).
import "@/systems/server-seed";

// ---------------------------------------------------------------------------
// Shared building blocks for API routes (rule 6: auth -> validate -> DB).
//
// withApi wraps a handler so every failure becomes a structured JSON error
// `{ error, details? }`: HttpError keeps its status, malformed JSON is 400,
// Postgres unique violations are 409, invalid input values are 400, and
// anything else is logged and returned as 500. Handlers can therefore throw
// instead of hand-building every error response. A database error is logged
// without the query's parameters or the refused row (loggableError). What a
// player can meet among these (signed out, a refused value, a server error)
// carries a code (rule 4).
// ---------------------------------------------------------------------------

import { CodedHttpError, HttpError, RetryLaterError } from "@/lib/api/http-error";
export { CodedHttpError, HttpError, RetryLaterError };

/** A JSON error response with a code: `{ error, code, params? }`. */
export function codedError(status: number, code: ApiErrorCode, params?: ApiErrorParams): NextResponse {
  return NextResponse.json(apiErrorBody(code, params), { status });
}

/** Postgres int4 id from a route segment. Rejects NaN, fractions, 0x10, overflow. */
export const IdSchema = z.coerce.number().int().positive().max(2_147_483_647);

export function parseId(raw: string, label = "id"): number {
  if (!/^\d+$/.test(raw)) throw new CodedHttpError(400, "invalidId", { label });
  const parsed = IdSchema.safeParse(raw);
  if (!parsed.success) throw new CodedHttpError(400, "invalidId", { label });
  return parsed.data;
}

// No request body of this app comes near this: a whole session with its lists
// is a few hundred kB at most, and the MCP's own limit is 2 MB. Without a
// ceiling anyone signed in could store megabytes per save.
const MAX_JSON_BYTES = 2 * 1024 * 1024;

export async function readJson(req: NextRequest | Request): Promise<unknown> {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_JSON_BYTES) throw new CodedHttpError(413, "bodyTooLarge");
  let text: string;
  try {
    text = await req.text();
  } catch {
    throw new HttpError(400, "Malformed JSON body");
  }
  // Counted in UTF-16 units, which never exceeds the byte count: a body over
  // the limit here is over it in bytes too. (A chunked body declares no length.)
  if (text.length > MAX_JSON_BYTES) throw new CodedHttpError(413, "bodyTooLarge");
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "Malformed JSON body");
  }
}

/** JSON body that must be an object (400 otherwise). */
export async function readJsonObject(req: NextRequest | Request): Promise<Record<string, unknown>> {
  const body = await readJson(req);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "Expected a JSON object");
  }
  return body as Record<string, unknown>;
}

/**
 * The 400 for input its schema refused: "Validation failed" with Zod's
 * details, as the MCP reads it, and the path of the first field that failed
 * as a param, so the page can name it in the player's language.
 */
export function validationError(error: z.ZodError): CodedHttpError {
  const field = z.core.toDotPath(error.issues[0]?.path ?? []);
  const details = z.flattenError(error);
  return field
    ? new CodedHttpError(400, "invalidField", { field }, details)
    : new CodedHttpError(400, "validationFailed", undefined, details);
}

export async function parseBody<T extends z.ZodType>(
  req: NextRequest | Request,
  schema: T,
): Promise<z.output<T>> {
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) throw validationError(parsed.error);
  return parsed.data;
}

/** The name of the constraint a Postgres error names, if any. */
function postgresConstraint(err: unknown): string | undefined {
  for (let e: unknown = err, depth = 0; e && depth < 3; depth++) {
    const name = (e as { constraint_name?: unknown; constraint?: unknown }).constraint_name ?? (e as { constraint?: unknown }).constraint;
    if (typeof name === "string") return name;
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}

function postgresCode(err: unknown): string | undefined {
  // drizzle wraps driver errors in DrizzleQueryError with the PostgresError as cause.
  for (let e: unknown = err, depth = 0; e && depth < 3; depth++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return code;
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}

export function errorResponse(err: unknown, where: string): NextResponse {
  if (err instanceof RetryLaterError) {
    return NextResponse.json(apiErrorBody(err.code, err.params, err.details), {
      status: err.status,
      headers: { "Retry-After": String(err.retryAfterSeconds) },
    });
  }
  if (err instanceof CodedHttpError) {
    return NextResponse.json(apiErrorBody(err.code, err.params, err.details), { status: err.status });
  }
  if (err instanceof HttpError) {
    return NextResponse.json(
      err.details === undefined ? { error: err.message } : { error: err.message, details: err.details },
      { status: err.status },
    );
  }
  const code = postgresCode(err);
  // The 4 MB cap on a row's data: too large, not a bug.
  if (code === "23514" && postgresConstraint(err)?.endsWith("_data_size")) {
    return NextResponse.json(apiErrorBody("rowTooLarge"), { status: 413 });
  }
  if (code === "23505") {
    return NextResponse.json(apiErrorBody("alreadyExists"), { status: 409 });
  }
  // 23514 (a CHECK constraint refused a row) is left to the 500 below on purpose:
  // kind and status are validated before they reach the database, so it means a
  // server bug or a schema that is behind the code, and it must be logged.
  if (code === "22P02" || code === "22003") {
    return NextResponse.json(apiErrorBody("invalidValue"), { status: 400 });
  }
  console.error(`[api] ${where} failed`, loggableError(err));
  return NextResponse.json(apiErrorBody("internalError"), { status: 500 });
}

/** How a route runs: `gameData: false` for one that never reads the game data. */
export interface ApiOptions {
  gameData?: boolean;
}

/**
 * A route with its errors answered as JSON (rule 6). Before it runs, the game
 * data as edited in /system-admin is made the active system: API routes
 * do not run the root layout, and a route that read RACES, CLASSES, the rules
 * ... without this read the bundled seed. That is the default, so no route
 * has to remember it; one that never reads the game data (the CSP reports,
 * the uploads, the live stream) says so with `gameData: false`.
 */
export function withApi<C, R extends Response>(
  handler: (req: NextRequest, ctx: C) => Promise<R>,
  options: ApiOptions = {},
): (req: NextRequest, ctx: C) => Promise<R | NextResponse> {
  const gameData = options.gameData ?? true;
  return async (req, ctx) => {
    try {
      if (gameData) await activateGameData(`${req.method} ${req.nextUrl.pathname}`);
      return await handler(req, ctx);
    } catch (err) {
      return errorResponse(err, `${req.method} ${req.nextUrl.pathname}`);
    }
  };
}

/**
 * The live system made active. A failure here never fails the route: it is
 * logged, and the route runs on the system that was active before.
 * loadActiveSystem itself already falls back to the seed when
 * the database cannot be read. Imported here, not at the top, so a module
 * that only needs the errors does not load the database client.
 */
async function activateGameData(where: string): Promise<void> {
  try {
    const { activateLiveSystem } = await import("@/systems/load");
    await activateLiveSystem();
  } catch (err) {
    console.error(`[api] ${where}: the live game data could not be made active`, loggableError(err));
  }
}

export interface ApiUser {
  id: string;
  isAdmin: boolean;
}

/**
 * The user signed in in the browser, else 401. For what only the person at the
 * keyboard does to their own account (delete it, change its password): an MCP
 * bearer token is not enough.
 */
export async function requireSessionUser(): Promise<ApiUser> {
  const user = (await sessionAuth())?.user;
  if (!user?.id) throw new CodedHttpError(401, "unauthorized");
  return { id: user.id, isAdmin: user.isAdmin === true };
}

/** Session user from the cookie session or an MCP bearer token, else 401. */
export async function requireApiUser(): Promise<ApiUser> {
  const session = await apiAuth();
  const user = session?.user;
  if (!user?.id) throw new CodedHttpError(401, "unauthorized");
  return { id: user.id, isAdmin: user.isAdmin === true };
}

/**
 * An admin signed in in the browser, else 401, or 403 "Forbidden" for anyone
 * else. An admin area's refusals have no code (route-inventory.ts), and an
 * MCP token is never admin.
 */
export async function requireAdmin(): Promise<ApiUser> {
  const user = await requireSessionUser();
  if (!user.isAdmin) throw new HttpError(403, "Forbidden");
  return user;
}
