import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { createOAuthRouter } from "./oauth.js";
import { generatePkce } from "./pkce.js";

// The OAuth proxy had no tests. It runs against a fake upstream provider
// (discovery and token endpoint on a local port), through the real router:
// redirect allowlist, the code hand-over, PKCE, single-use codes, refresh and
// the sign-in rate limit.

let idp: Server;
let mcp: Server;
let idpUrl: string;
let mcpUrl: string;
const upstreamCalls: URLSearchParams[] = [];
let ipCounter = 0;

/** Each test signs in from its own address, so the per-address limit is its own. */
const freshIp = (): string => `10.0.0.${++ipCounter}`;

function sendJson(res: import("node:http").ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

before(async () => {
  idp = createServer(async (req, res) => {
    if (req.url === "/.well-known/openid-configuration") {
      return sendJson(res, 200, {
        issuer: idpUrl,
        authorization_endpoint: `${idpUrl}/auth`,
        token_endpoint: `${idpUrl}/token`,
        jwks_uri: `${idpUrl}/jwks`,
      });
    }
    if (req.method === "POST" && req.url === "/token") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const form = new URLSearchParams(raw);
      upstreamCalls.push(form);
      if (form.get("client_secret") !== "secret") return sendJson(res, 401, { error: "invalid_client" });
      if (form.get("grant_type") === "authorization_code") {
        return sendJson(res, 200, { access_token: `at-${form.get("code")}`, refresh_token: "rt-1", expires_in: 120, token_type: "Bearer" });
      }
      if (form.get("grant_type") === "refresh_token" && form.get("refresh_token") === "rt-1") {
        return sendJson(res, 200, { access_token: "at-refreshed", refresh_token: "rt-2", expires_in: 90, token_type: "Bearer" });
      }
      return sendJson(res, 400, { error: "invalid_grant" });
    }
    sendJson(res, 404, { error: "not found" });
  });
  await new Promise<void>((r) => idp.listen(0, "127.0.0.1", r));
  idpUrl = `http://127.0.0.1:${(idp.address() as AddressInfo).port}`;

  const app = express();
  app.set("trust proxy", true);
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));
  mcp = createServer(app);
  await new Promise<void>((r) => mcp.listen(0, "127.0.0.1", r));
  mcpUrl = `http://127.0.0.1:${(mcp.address() as AddressInfo).port}`;
  app.use(
    createOAuthRouter({
      publicUrl: mcpUrl,
      providers: [{ id: "kc", label: "Test <IdP>", issuerUrl: idpUrl, clientId: "mcp", clientSecret: "secret" }],
      allowedRedirectUris: ["https://claude.ai/api/mcp/auth_callback", "https://chatgpt.com/connector/oauth/*"],
    }),
  );
});

after(async () => {
  await new Promise<void>((r) => mcp.close(() => r()));
  await new Promise<void>((r) => idp.close(() => r()));
});

function authorize(ip: string, params: Record<string, string>): Promise<Response> {
  return fetch(`${mcpUrl}/mcp/oauth/authorize?${new URLSearchParams(params)}`, { headers: { "x-forwarded-for": ip } });
}

function token(ip: string, form: Record<string, string>): Promise<Response> {
  return fetch(`${mcpUrl}/mcp/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": ip },
    body: new URLSearchParams(form).toString(),
  });
}

const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

/** Authorize, follow the sign-in button, come back from the provider: the MCP code. */
async function signIn(ip: string, challenge: string, redirectUri = REDIRECT): Promise<{ code: string; state: string | null }> {
  const page = await authorize(ip, { client_id: "c", redirect_uri: redirectUri, code_challenge: challenge, code_challenge_method: "S256", state: "client-state" });
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /Sign in with Test &lt;IdP&gt;/, "the provider label is escaped");
  const href = html.match(/href="([^"]+)"/)?.[1]?.replace(/&amp;/g, "&");
  assert.ok(href, html);
  const upstream = new URL(href);
  assert.equal(upstream.origin + upstream.pathname, `${idpUrl}/auth`);
  assert.equal(upstream.searchParams.get("redirect_uri"), `${mcpUrl}/mcp/oauth/oidc-callback`);
  assert.equal(upstream.searchParams.get("code_challenge_method"), "S256");

  const back = await fetch(`${mcpUrl}/mcp/oauth/oidc-callback?code=up-code&state=${upstream.searchParams.get("state")}`, { redirect: "manual" });
  assert.equal(back.status, 302);
  const location = new URL(back.headers.get("location") ?? "");
  assert.equal(location.origin + location.pathname, redirectUri);
  return { code: location.searchParams.get("code") ?? "", state: location.searchParams.get("state") };
}

test("metadata names the endpoints under the public URL", async () => {
  const meta = await (await fetch(`${mcpUrl}/.well-known/oauth-authorization-server`)).json();
  assert.equal(meta.token_endpoint, `${mcpUrl}/mcp/oauth/token`);
  assert.deepEqual(meta.code_challenge_methods_supported, ["S256"]);
  const resource = await (await fetch(`${mcpUrl}/.well-known/oauth-protected-resource/mcp/play`)).json();
  assert.equal(resource.resource, `${mcpUrl}/mcp/play`);
});

// Only the exact callback URL; another page on the same site, a
// changed query or path, or http is refused.
test("a redirect that is not exactly an allowed callback is refused", async () => {
  const { challenge } = generatePkce();
  for (const uri of [
    "https://evil.example/cb",
    "https://claude.ai/any/other/path",
    "https://claude.ai/api/mcp/auth_callback?next=https://evil.example",
    "https://claude.ai/api/mcp/auth_callback/../../logout",
    "https://claude.ai/api/mcp/auth_callback#x",
    "https://CLAUDE.ai/api/mcp/auth_callback",
    "http://claude.ai/api/mcp/auth_callback",
    "https://claude.ai.evil.example/api/mcp/auth_callback",
    "https://chatgpt.com/connector/oauth/",
    "https://chatgpt.com/connector/oauth/..",
    "https://chatgpt.com/connector/oauth/%2e%2e",
    "https://chatgpt.com/connector/oauth/a/b",
    "https://chatgpt.com/connector/oauth/a?x=1",
    "not a url",
  ]) {
    const r = await authorize(freshIp(), { client_id: "c", redirect_uri: uri, code_challenge: challenge });
    assert.equal(r.status, 400, uri);
    assert.match((await r.json()).error_description, /Redirect URI not allowed/, uri);
  }
  const plain = await authorize(freshIp(), { client_id: "c", redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: "plain" });
  assert.equal(plain.status, 400);
});

test("the sign-in page names where it goes back to", async () => {
  const { challenge } = generatePkce();
  const r = await authorize(freshIp(), { client_id: "c", redirect_uri: REDIRECT, code_challenge: challenge });
  assert.equal(r.status, 200);
  assert.match(await r.text(), /connect the AI client at <strong>claude\.ai<\/strong>/);
});

test("ChatGPT's callback per connector is one more path segment", async () => {
  const ip = freshIp();
  const pkce = generatePkce();
  const uri = "https://chatgpt.com/connector/oauth/abc_123-X";
  const { code } = await signIn(ip, pkce.challenge, uri);
  const r = await token(ip, { grant_type: "authorization_code", code, code_verifier: pkce.verifier, redirect_uri: uri });
  assert.equal(r.status, 200);
});

test("the right verifier gets the upstream token once; the code cannot be used again", async () => {
  const ip = freshIp();
  const pkce = generatePkce();
  const { code, state } = await signIn(ip, pkce.challenge);
  assert.equal(state, "client-state");
  const exchange = upstreamCalls.at(-1);
  assert.equal(exchange?.get("grant_type"), "authorization_code");
  assert.ok(exchange?.get("code_verifier"), "the upstream leg uses PKCE too");

  const r = await token(ip, { grant_type: "authorization_code", code, code_verifier: pkce.verifier, redirect_uri: REDIRECT });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { access_token: "at-up-code", token_type: "Bearer", expires_in: 120, refresh_token: "kc:rt-1" });

  const again = await token(ip, { grant_type: "authorization_code", code, code_verifier: pkce.verifier, redirect_uri: REDIRECT });
  assert.equal(again.status, 400);
  assert.equal((await again.json()).error, "invalid_grant");
});

test("a wrong verifier fails and burns the code", async () => {
  const ip = freshIp();
  const pkce = generatePkce();
  const { code } = await signIn(ip, pkce.challenge);
  const wrong = await token(ip, { grant_type: "authorization_code", code, code_verifier: generatePkce().verifier, redirect_uri: REDIRECT });
  assert.equal(wrong.status, 400);
  assert.match((await wrong.json()).error_description, /PKCE/);
  const right = await token(ip, { grant_type: "authorization_code", code, code_verifier: pkce.verifier, redirect_uri: REDIRECT });
  assert.equal(right.status, 400);
});

test("the token request must repeat the redirect_uri from authorize", async () => {
  const ip = freshIp();
  const pkce = generatePkce();
  const { code } = await signIn(ip, pkce.challenge);
  const r = await token(ip, { grant_type: "authorization_code", code, code_verifier: pkce.verifier });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error_description, /redirect_uri/);
});

test("an unknown state at the callback is refused", async () => {
  const r = await fetch(`${mcpUrl}/mcp/oauth/oidc-callback?code=x&state=nope`, { redirect: "manual" });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error_description, /Unknown or expired state/);
});

test("refresh: the provider-prefixed token is renewed upstream; unknown or dead ones are invalid_grant", async () => {
  const ip = freshIp();
  const ok = await token(ip, { grant_type: "refresh_token", refresh_token: "kc:rt-1" });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { access_token: "at-refreshed", token_type: "Bearer", expires_in: 90, refresh_token: "kc:rt-2" });

  for (const refresh_token of ["rt-1", "other:rt-1", ""]) {
    const r = await token(ip, { grant_type: "refresh_token", refresh_token });
    assert.equal(r.status, 400, refresh_token);
    assert.match((await r.json()).error_description, /Unknown refresh token/);
  }
  const dead = await token(ip, { grant_type: "refresh_token", refresh_token: "kc:revoked" });
  assert.equal(dead.status, 400);
  assert.equal((await dead.json()).error, "invalid_grant");
});

test("the eleventh sign-in attempt from one address in the window gets 429", async () => {
  const ip = freshIp();
  const { challenge } = generatePkce();
  const statuses: number[] = [];
  for (let i = 0; i < 11; i++) {
    const r = await authorize(ip, { client_id: "c", redirect_uri: REDIRECT, code_challenge: challenge });
    await r.arrayBuffer();
    statuses.push(r.status);
  }
  assert.deepEqual(statuses, [...Array(10).fill(200), 429]);
  const other = await authorize(freshIp(), { client_id: "c", redirect_uri: REDIRECT, code_challenge: challenge });
  assert.equal(other.status, 200, "another address is not affected");
});

// The code exchange comes from the AI vendor's servers, shared by
// many users. Valid codes are not counted against that address; failures are,
// and an address over its limit for failures still exchanges a valid code.
test("valid code exchanges from one shared address are not limited; failed ones are", async () => {
  const vendor = freshIp();
  for (let i = 0; i < 12; i++) {
    const pkce = generatePkce();
    const { code } = await signIn(freshIp(), pkce.challenge);
    const r = await token(vendor, { grant_type: "authorization_code", code, code_verifier: pkce.verifier, redirect_uri: REDIRECT });
    await r.arrayBuffer();
    assert.equal(r.status, 200, `exchange ${i + 1}`);
  }
  const statuses: number[] = [];
  for (let i = 0; i < 11; i++) {
    const r = await token(vendor, { grant_type: "authorization_code", code: "nope", code_verifier: "x", redirect_uri: REDIRECT });
    await r.arrayBuffer();
    statuses.push(r.status);
  }
  assert.deepEqual(statuses, [...Array(10).fill(400), 429]);
  const pkce = generatePkce();
  const { code } = await signIn(freshIp(), pkce.challenge);
  const ok = await token(vendor, { grant_type: "authorization_code", code, code_verifier: pkce.verifier, redirect_uri: REDIRECT });
  assert.equal(ok.status, 200, "a valid code still works from that address");
});
