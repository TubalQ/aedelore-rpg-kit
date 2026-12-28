import { test } from "node:test";
import assert from "node:assert/strict";
import { authorizeSessionToken, sessionClaims, type ValidatedToken } from "./session-auth.js";
import { TokenRef } from "./token-ref.js";

// A renewed access token of the same user used to close the MCP
// session with 404. Now the session takes the token if it expires later, and
// a token of another user is still refused.

const USER = "user-1";

function session(token = "old", exp = 1000): { token: TokenRef; userId: string } {
  return { token: new TokenRef(token, exp, USER), userId: USER };
}

/** A validator that knows a fixed set of tokens; `delayMs` lets answers cross. */
function validator(
  known: Record<string, { userId: string; exp: number; delayMs?: number }>,
): (authHeader: string | undefined) => Promise<ValidatedToken | null> {
  return async (authHeader) => {
    const token = authHeader?.replace(/^Bearer /, "") ?? "";
    const entry = known[token];
    if (!entry) return null;
    if (entry.delayMs) await new Promise((r) => setTimeout(r, entry.delayMs));
    return { token, userId: entry.userId, exp: entry.exp, isAdmin: false };
  };
}

test("the session's own token passes and swaps nothing", async () => {
  const s = session();
  const r = await authorizeSessionToken(s, "Bearer old", validator({ old: { userId: USER, exp: 1000 } }));
  assert.deepEqual(r, { ok: true, swapped: false });
  assert.equal(s.token.get(), "old");
});

test("a renewed token of the same user with a later exp is taken over", async () => {
  const s = session();
  const r = await authorizeSessionToken(s, "Bearer new", validator({ new: { userId: USER, exp: 1300 } }));
  assert.deepEqual(r, { ok: true, swapped: true });
  assert.equal(s.token.get(), "new");
  assert.equal(s.token.exp, 1300);
});

test("an older token of the same user passes but does not swap back", async () => {
  const s = session("new", 1300);
  const r = await authorizeSessionToken(s, "Bearer old", validator({ old: { userId: USER, exp: 1000 } }));
  assert.deepEqual(r, { ok: true, swapped: false });
  assert.equal(s.token.get(), "new");
});

test("a token with the same exp does not swap", async () => {
  const s = session("a", 1000);
  const r = await authorizeSessionToken(s, "Bearer b", validator({ b: { userId: USER, exp: 1000 } }));
  assert.deepEqual(r, { ok: true, swapped: false });
  assert.equal(s.token.get(), "a");
});

test("a token of another user is refused and the session keeps its token", async () => {
  const s = session();
  const r = await authorizeSessionToken(s, "Bearer other", validator({ other: { userId: "user-2", exp: 9999 } }));
  assert.deepEqual(r, { ok: false, error: "Token belongs to another user" });
  assert.equal(s.token.get(), "old");
  assert.equal(s.token.exp, 1000);
});

test("an invalid or missing token is refused", async () => {
  const s = session();
  const validate = validator({});
  assert.deepEqual(await authorizeSessionToken(s, "Bearer forged", validate), {
    ok: false,
    error: "Invalid or missing bearer token",
  });
  assert.deepEqual(await authorizeSessionToken(s, undefined, validate), {
    ok: false,
    error: "Invalid or missing bearer token",
  });
  assert.equal(s.token.get(), "old");
});

test("parallel requests whose answers cross end on the latest token", async () => {
  // The newer token validates first, then a slow request with the older one
  // lands: the session must stay on the newer token.
  const s = session("t0", 1000);
  const validate = validator({
    t0: { userId: USER, exp: 1000 },
    t1: { userId: USER, exp: 1300, delayMs: 30 },
    t2: { userId: USER, exp: 1600, delayMs: 5 },
    intruder: { userId: "user-2", exp: 9999, delayMs: 15 },
  });
  const results = await Promise.all([
    authorizeSessionToken(s, "Bearer t1", validate),
    authorizeSessionToken(s, "Bearer t2", validate),
    authorizeSessionToken(s, "Bearer intruder", validate),
    authorizeSessionToken(s, "Bearer t0", validate),
  ]);
  assert.deepEqual(results, [
    { ok: true, swapped: false },
    { ok: true, swapped: true },
    { ok: false, error: "Token belongs to another user" },
    { ok: true, swapped: false },
  ]);
  assert.equal(s.token.get(), "t2");
  assert.equal(s.token.exp, 1600);
});

test("sessionClaims needs a non-empty sub and a numeric exp", () => {
  assert.deepEqual(sessionClaims({ sub: USER, exp: 1000, azp: "mcp-client" }), { userId: USER, exp: 1000 });
  // Two tokens without sub would otherwise count as the same user.
  assert.equal(sessionClaims({ exp: 1000 }), null);
  assert.equal(sessionClaims({ sub: "", exp: 1000 }), null);
  assert.equal(sessionClaims({ sub: USER }), null);
  assert.equal(sessionClaims({ sub: USER, exp: "1000" }), null);
});

test("a token that cannot be checked is passed on as the validator's error, not refused", async () => {
  const s = session();
  const down = new Error("keys unavailable");
  await assert.rejects(
    authorizeSessionToken(s, "Bearer new", async () => {
      throw down;
    }),
    (err) => err === down,
  );
  assert.equal(s.token.get(), "old");
});
