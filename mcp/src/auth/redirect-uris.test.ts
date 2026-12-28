import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_REDIRECT_SETTING, isAllowedRedirect, parseRedirectSetting } from "./redirect-uris.js";

// The setting lists exact callback URLs. The old form (a host per
// client, as in the server's env) is read as that client's callbacks.

function uris(raw: string): string[] {
  const r = parseRedirectSetting(raw);
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r.value.uris;
}

function problem(raw: string): string {
  const r = parseRedirectSetting(raw);
  assert.equal(r.ok, false, raw);
  return r.ok ? "" : r.error;
}

test("the old host form is read as the known callbacks, and said so", () => {
  const r = parseRedirectSetting("claude.ai, chatgpt.com");
  assert.ok(r.ok);
  assert.deepEqual(r.value.legacyHosts, ["claude.ai", "chatgpt.com"]);
  assert.deepEqual(r.value.uris, [
    "https://claude.ai/api/mcp/auth_callback",
    "https://chatgpt.com/connector_platform_oauth_redirect",
    "https://chatgpt.com/connector/oauth/*",
  ]);
  assert.deepEqual(uris(DEFAULT_REDIRECT_SETTING), r.value.uris);
});

test("exact URLs are kept as written, http only on localhost", () => {
  assert.deepEqual(uris("https://claude.ai/api/mcp/auth_callback,http://localhost:6274/oauth/callback"), [
    "https://claude.ai/api/mcp/auth_callback",
    "http://localhost:6274/oauth/callback",
  ]);
  assert.match(problem("http://claude.ai/api/mcp/auth_callback"), /https/);
});

test("an unknown bare host, a fragment, an odd spelling or an empty list is refused", () => {
  assert.match(problem("localhost"), /neither a URL nor a known client host/);
  assert.match(problem("evil.example"), /neither a URL/);
  assert.match(problem("constructor"), /neither a URL/);
  assert.match(problem("https://claude.ai/cb#x"), /fragment/);
  assert.match(problem("https://Claude.ai/cb"), /should be written as "https:\/\/claude\.ai\/cb"/);
  assert.match(problem(" , "), /no callback URL/);
});

test("a match is the exact string; /* takes one plain segment", () => {
  const allowed = ["https://claude.ai/api/mcp/auth_callback", "https://chatgpt.com/connector/oauth/*"];
  assert.ok(isAllowedRedirect("https://claude.ai/api/mcp/auth_callback", allowed));
  assert.ok(isAllowedRedirect("https://chatgpt.com/connector/oauth/abc-1_2", allowed));
  for (const uri of [
    "https://claude.ai/api/mcp/auth_callback/",
    "https://claude.ai/api/mcp/auth_callback?x",
    "https://chatgpt.com/connector/oauth/a.b",
    "https://chatgpt.com/connector/oauth/a/b",
    "https://chatgpt.com/connector/oauth/",
  ]) {
    assert.equal(isAllowedRedirect(uri, allowed), false, uri);
  }
});
