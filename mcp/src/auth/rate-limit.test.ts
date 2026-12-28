import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRateLimit } from "./rate-limit.js";

// Token refreshes are counted apart from sign-ins, so the users behind
// one shared address (claude.ai) do not use up each other's sign-in attempts.

test("sign-ins are limited to 10 per address", () => {
  for (let i = 0; i < 10; i++) assert.equal(checkRateLimit("203.0.113.1"), false);
  assert.equal(checkRateLimit("203.0.113.1"), true);
});

test("refreshes do not count against sign-ins, nor the other way round", () => {
  for (let i = 0; i < 50; i++) assert.equal(checkRateLimit("203.0.113.2", "refresh"), false);
  assert.equal(checkRateLimit("203.0.113.2"), false);
  for (let i = 0; i < 10; i++) checkRateLimit("203.0.113.3");
  assert.equal(checkRateLimit("203.0.113.3"), true);
  assert.equal(checkRateLimit("203.0.113.3", "refresh"), false);
});

test("refreshes have their own ceiling", () => {
  for (let i = 0; i < 300; i++) assert.equal(checkRateLimit("203.0.113.4", "refresh"), false);
  assert.equal(checkRateLimit("203.0.113.4", "refresh"), true);
});

test("failed code exchanges have their own count, apart from the sign-in page", () => {
  for (let i = 0; i < 10; i++) assert.equal(checkRateLimit("203.0.113.5", "exchange"), false);
  assert.equal(checkRateLimit("203.0.113.5", "exchange"), true);
  assert.equal(checkRateLimit("203.0.113.5"), false);
});
