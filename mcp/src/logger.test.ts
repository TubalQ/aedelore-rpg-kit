import { test } from "node:test";
import assert from "node:assert/strict";
import { Writable } from "node:stream";
import { errors } from "jose";
import pino from "pino";
import { loggerOptions, serializeError } from "./logger.js";

const TOKEN = "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sig";

/** A logger with the real options, writing its JSON lines to an array. */
function capturingLogger(): { log: pino.Logger; lines: () => Record<string, unknown>[] } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc, done) {
      chunks.push(chunk.toString());
      done();
    },
  });
  const log = pino({ ...loggerOptions, level: "info" }, stream);
  const lines = (): Record<string, unknown>[] =>
    chunks.join("").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
  return { log, lines };
}

// An expired token's claims (e-mail, name, roles) must not reach the log.
test("a jose JWT error is logged without its payload", () => {
  const payload = { email: "spelare@example.com", name: "Spelare", realm_access: { roles: ["user"] } };
  const err = new errors.JWTExpired('"exp" claim timestamp check failed', payload, "exp", "check_failed");
  const out = serializeError(err) as Record<string, unknown>;
  assert.equal(out.payload, undefined);
  assert.equal(out.claim, "exp");
  assert.doesNotMatch(JSON.stringify(out), /spelare@example\.com/);
});

test("token-looking strings in an error message are redacted", () => {
  const out = serializeError(new Error(`bad token ${TOKEN}`)) as Record<string, unknown>;
  assert.equal(out.message, "bad token [REDACTED].sig");
});

// The options themselves, run through pino (the bump to pino 10 must keep them).
test("the logged message has its tokens redacted", () => {
  const { log, lines } = capturingLogger();
  log.info(`login with ${TOKEN}`);
  log.info({ tool: "x" }, `retry ${TOKEN}`);
  const [first, second] = lines();
  assert.equal(first.msg, "login with [REDACTED].sig");
  assert.equal(second.msg, "retry [REDACTED].sig");
  assert.equal(second.tool, "x");
});

test("a logged error goes through the error serializer", () => {
  const { log, lines } = capturingLogger();
  const err = new errors.JWTExpired(`expired ${TOKEN}`, { email: "spelare@example.com" }, "exp", "check_failed");
  log.error({ err }, "auth failed");
  const [line] = lines();
  const out = line.err as Record<string, unknown>;
  assert.equal(out.message, "expired [REDACTED].sig");
  assert.equal(out.payload, undefined);
  assert.equal(out.type, "JWTExpired");
  assert.doesNotMatch(JSON.stringify(line), /spelare@example\.com|eyJhbGci/);
});

test("a logged request has its authorization header redacted", () => {
  const { log, lines } = capturingLogger();
  const headers = { authorization: `Bearer ${TOKEN}`, accept: "application/json" };
  log.info({ req: { method: "POST", url: "/mcp", headers } }, "request");
  const req = lines()[0].req as { method: string; url: string; headers: Record<string, unknown> };
  assert.equal(req.method, "POST");
  assert.equal(req.url, "/mcp");
  assert.equal(req.headers.authorization, "[REDACTED]");
  assert.equal(req.headers.accept, "application/json");
});

test("a child logger carries its bindings and the same redaction", () => {
  const { log, lines } = capturingLogger();
  log.child({ toolName: "roll_dice", correlationId: "c1" }).warn(`slow ${TOKEN}`);
  const [line] = lines();
  assert.equal(line.toolName, "roll_dice");
  assert.equal(line.correlationId, "c1");
  assert.equal(line.msg, "slow [REDACTED].sig");
  assert.equal(line.level, 40);
});
