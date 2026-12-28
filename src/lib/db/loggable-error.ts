import { DrizzleQueryError } from "drizzle-orm";

// What a failed database call may put in the server log. Drizzle's error
// (DrizzleQueryError) carries the query and its parameters in its message
// and stack, which hold what players wrote (a character's data, a session's
// notes), and the Postgres error's `detail` quotes the refused row. The log
// gets the Postgres code, constraint, table and message, and where in the
// code it failed, nothing of the values.

/** A database error as it is logged. */
export interface LoggedDbError {
  /** The Postgres error code (SQLSTATE), or the driver's code for a connection error. */
  code?: string;
  constraint?: string;
  table?: string;
  /** Left out for data exceptions (SQLSTATE class 22), whose messages quote the value. */
  message?: string;
  /** The call stack of the error, without its message. */
  at: string[];
}

const SQLSTATE = /^[0-9A-Z]{5}$/;
const MAX_FRAMES = 12;

/** The error and the errors it wraps (`cause`), outermost first. */
function chain(err: unknown): object[] {
  const out: object[] = [];
  for (let e: unknown = err; typeof e === "object" && e !== null && out.length < 4; e = (e as { cause?: unknown }).cause) out.push(e);
  return out;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

function isPostgresError(e: object): boolean {
  const code = (e as { code?: unknown }).code;
  return typeof code === "string" && SQLSTATE.test(code) && "severity" in e;
}

/**
 * The stack's frames ("at ..." lines). A stack starts with the error's name
 * and message, and Drizzle's message has the parameters on lines of their
 * own, so the message is cut off whole first; a stack that does not start
 * with it gives no frames.
 */
function frames(err: object): string[] {
  const stack = text((err as { stack?: unknown }).stack) ?? "";
  const name = text((err as { name?: unknown }).name) ?? "Error";
  const message = text((err as { message?: unknown }).message);
  const header = message ? `${name}: ${message}` : name;
  if (!stack.startsWith(header)) return [];
  return stack
    .slice(header.length)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("at "))
    .slice(0, MAX_FRAMES);
}

/**
 * The error to log: for a database error the safe summary above, any other
 * error as it is.
 */
export function loggableError(err: unknown): unknown {
  const errors = chain(err);
  const query = errors.find((e) => e instanceof DrizzleQueryError);
  const pg = errors.find(isPostgresError);
  if (!query && !pg) return err;
  const top = errors[0];
  if (pg) {
    const code = text((pg as { code?: unknown }).code);
    return {
      code,
      constraint: text((pg as { constraint_name?: unknown }).constraint_name),
      table: text((pg as { table_name?: unknown }).table_name),
      message: code?.startsWith("22") ? undefined : text((pg as { message?: unknown }).message),
      at: frames(top),
    } satisfies LoggedDbError;
  }
  // A query that failed outside Postgres (a lost connection): the driver's
  // error, never the query's own message.
  const cause = query ? (query as { cause?: unknown }).cause : undefined;
  const driver = typeof cause === "object" && cause !== null ? cause : undefined;
  return {
    code: text((driver as { code?: unknown } | undefined)?.code),
    message: text((driver as { message?: unknown } | undefined)?.message) ?? "database query failed",
    at: frames(top),
  } satisfies LoggedDbError;
}
