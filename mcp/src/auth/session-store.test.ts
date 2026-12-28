import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { McpSessionStore, type SessionData } from "./session-store.js";
import { TokenRef } from "./token-ref.js";

// The session store had no tests. It bounds memory (TTL, a cap per user,
// a global cap) and closes what it drops, so a leak or a wrong eviction shows
// up only in production.

const HOUR = 60 * 60 * 1000;
const realNow = Date.now;
let now: number;
let store: McpSessionStore;

function session(userId: string, closed: string[], id: string): SessionData {
  return {
    transport: { close: () => closed.push(`transport:${id}`) },
    server: { close: () => closed.push(`server:${id}`) },
    token: new TokenRef("t", 0, "u"),
    userId,
    isAdmin: false,
    createdAt: now,
  };
}

beforeEach(() => {
  now = 1_000_000;
  Date.now = () => now;
  store = new McpSessionStore();
});

afterEach(() => {
  store.destroy();
  Date.now = realNow;
});

test("a session idle past the TTL is gone and closed; use renews it", () => {
  const closed: string[] = [];
  store.set("a", session("u", closed, "a"));
  store.set("b", session("u", closed, "b"));
  now += 1.5 * HOUR;
  assert.ok(store.get("a"), "still within the TTL");
  now += 1 * HOUR; // a was used 1 h ago, b 2.5 h ago
  assert.ok(store.get("a"));
  assert.equal(store.get("b"), undefined);
  assert.deepEqual(closed, ["transport:b", "server:b"]);
  assert.equal(store.count(), 1);
});

test("cleanup drops every expired session", () => {
  const closed: string[] = [];
  store.set("a", session("u", closed, "a"));
  store.set("b", session("v", closed, "b"));
  now += 3 * HOUR;
  store.cleanup();
  assert.equal(store.count(), 0);
  assert.equal(closed.length, 4);
});

test("the eleventh session of one user closes that user's least recently used", () => {
  const closed: string[] = [];
  for (let i = 0; i < 10; i++) {
    store.set(`s${i}`, session("u", closed, `s${i}`));
    now += 1000;
  }
  store.set("other", session("v", closed, "other"));
  now += 1000;
  store.get("s0"); // s0 is now the most recent; s1 is the oldest
  store.set("s10", session("u", closed, "s10"));
  assert.deepEqual(closed, ["transport:s1", "server:s1"]);
  assert.equal(store.count(), 11);
  assert.ok(store.get("s0"));
  assert.ok(store.get("other"), "another user's session is untouched");
});

// A full store never closes another user's active session.
test("a full store refuses a newcomer rather than close another user's active session", () => {
  const closed: string[] = [];
  for (let i = 0; i < 150; i++) {
    store.set(`s${i}`, session(`user${i}`, closed, `s${i}`));
    now += 1000;
  }
  assert.equal(store.set("new", session("newcomer", closed, "new")), false);
  assert.equal(store.count(), 150);
  assert.deepEqual(closed, []);
  assert.equal(store.get("new"), undefined);
  assert.ok(store.get("s0"));
});

test("a full store with no one else idle closes the user's own least recently used session", () => {
  const closed: string[] = [];
  store.set("mine", session("u", closed, "mine"));
  now += 1000;
  for (let i = 0; i < 149; i++) {
    store.set(`s${i}`, session(`user${i}`, closed, `s${i}`));
    now += 1000;
  }
  assert.equal(store.set("mine2", session("u", closed, "mine2")), true);
  assert.deepEqual(closed, ["transport:mine", "server:mine"]);
  assert.equal(store.count(), 150);
});

// Two clients of one user (two conversations, or /mcp and /mcp/play) used to
// close each other's live session in turn while idle sessions stayed open.
test("a full store closes an idle session of another user before the user's own active one", () => {
  const closed: string[] = [];
  for (let i = 0; i < 149; i++) {
    store.set(`s${i}`, session(`user${i}`, closed, `s${i}`));
    now += 1000;
  }
  now += HOUR; // every other session idle for about an hour
  store.set("conv1", session("u", closed, "conv1"));
  now += 10 * 1000;
  assert.equal(store.set("conv2", session("u", closed, "conv2")), true);
  assert.deepEqual(closed, ["transport:s0", "server:s0"]);
  assert.ok(store.get("conv1"), "the user's active session stays");
  assert.equal(store.set("conv3", session("u", closed, "conv3")), true);
  assert.deepEqual(closed, ["transport:s0", "server:s0", "transport:s1", "server:s1"]);
  assert.ok(store.get("conv1"));
  assert.ok(store.get("conv2"));
  assert.equal(store.count(), 150);
});

test("a full store closes another user's session only after 30 minutes idle", () => {
  const closed: string[] = [];
  for (let i = 0; i < 150; i++) {
    store.set(`s${i}`, session(`user${i}`, closed, `s${i}`));
    now += 1000;
  }
  now += 30 * 60 * 1000 - 150 * 1000 + 500; // s0 idle a little over 30 minutes, s1 just under
  for (let i = 2; i < 150; i++) store.get(`s${i}`);
  assert.equal(store.set("new", session("newcomer", closed, "new")), true);
  assert.deepEqual(closed, ["transport:s0", "server:s0"]);
  assert.equal(store.set("new2", session("other", closed, "new2")), false, "s1 is not yet idle long enough");
});

test("setting an existing id again replaces it without evicting anything", () => {
  const closed: string[] = [];
  for (let i = 0; i < 10; i++) store.set(`s${i}`, session("u", closed, `s${i}`));
  store.set("s3", session("u", closed, "s3"));
  assert.equal(store.count(), 10);
  assert.deepEqual(closed, []);
});

test("delete closes once and is safe to repeat, also from the close callback", () => {
  const closed: string[] = [];
  const data = session("u", closed, "a");
  data.transport = { close: () => { closed.push("transport:a"); store.delete("a"); } };
  store.set("a", data);
  assert.equal(store.delete("a"), true);
  assert.equal(store.delete("a"), false);
  assert.deepEqual(closed, ["transport:a", "server:a"]);
});

test("a close that throws does not stop the other from closing", () => {
  const closed: string[] = [];
  const data = session("u", closed, "a");
  data.transport = { close: () => { throw new Error("boom"); } };
  store.set("a", data);
  assert.equal(store.delete("a"), true);
  assert.deepEqual(closed, ["server:a"]);
});

test("destroy closes every session", () => {
  const closed: string[] = [];
  store.set("a", session("u", closed, "a"));
  store.set("b", session("v", closed, "b"));
  store.destroy();
  assert.equal(store.count(), 0);
  assert.equal(closed.length, 4);
});
