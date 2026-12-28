import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { SignJWT, exportJWK, generateKeyPair, type JSONWebKeySet } from "jose";
import { AUTH_UNAVAILABLE, OidcUnavailableError, UpstreamTokenError, refreshFailure, validateJwt } from "./oidc.js";

// Only the provider saying the grant is bad ends the client's session.
test("a rejected grant is passed on as invalid_grant", () => {
  const out = refreshFailure(new UpstreamTokenError(400, "invalid_grant", '{"error":"invalid_grant"}'));
  assert.equal(out.status, 400);
  assert.equal(out.body.error, "invalid_grant");
});

test("a 5xx from the provider is temporary", () => {
  const out = refreshFailure(new UpstreamTokenError(503, undefined, "<html>Service Unavailable</html>"));
  assert.equal(out.status, 503);
  assert.equal(out.body.error, "temporarily_unavailable");
});

test("a timeout or network error is temporary", () => {
  const timeout = new DOMException("The operation was aborted due to timeout", "TimeoutError");
  assert.equal(refreshFailure(timeout).status, 503);
  assert.equal(refreshFailure(new TypeError("fetch failed")).status, 503);
});

// A token is only refused (401 and a challenge) when it is not valid. When the
// issuer's discovery document or keys cannot be fetched, the last good copy is
// used; without one validateJwt throws OidcUnavailableError, which the server
// answers with a temporary 503 and no challenge.

const CLIENT = "mcp-client";
const realFetch = globalThis.fetch;
const realNow = Date.now;
let clock = 0;
Date.now = () => realNow() + clock;
after(() => {
  globalThis.fetch = realFetch;
  Date.now = realNow;
});

/** What the fake issuer answers; `down` makes every request fail as a refused connection does. */
const upstream = { down: false, jwksStatus: 200, calls: [] as string[] };
let issuerSeq = 0;

beforeEach(() => {
  upstream.down = false;
  upstream.jwksStatus = 200;
  upstream.calls = [];
});

async function signer(kid = "k1"): Promise<{ jwks: JSONWebKeySet; sign: (claims?: Record<string, unknown>) => Promise<string> }> {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwks = { keys: [{ ...(await exportJWK(publicKey)), kid, alg: "RS256" }] };
  return {
    jwks,
    sign: (claims = {}) =>
      new SignJWT({ azp: CLIENT, ...claims })
        .setProtectedHeader({ alg: "RS256", kid })
        .setIssuer(currentIssuer)
        .setSubject("subject-1")
        .setExpirationTime(Math.floor(Date.now() / 1000) + 3 * 24 * 3600)
        .sign(privateKey),
  };
}

let currentIssuer = "";
/** A fresh issuer (the module caches per issuer) serving these keys. */
function serveIssuer(jwks: JSONWebKeySet): string {
  currentIssuer = `https://kc${++issuerSeq}.example/realms/test`;
  const issuer = currentIssuer;
  globalThis.fetch = async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    upstream.calls.push(url);
    if (upstream.down) throw new TypeError("fetch failed");
    if (url === `${issuer}/.well-known/openid-configuration`) {
      return new Response(JSON.stringify({ issuer, jwks_uri: `${issuer}/certs`, token_endpoint: `${issuer}/token`, authorization_endpoint: `${issuer}/auth` }));
    }
    if (url === `${issuer}/certs`) return new Response(JSON.stringify(jwks), { status: upstream.jwksStatus });
    return new Response("not found", { status: 404 });
  };
  return issuer;
}

test("a valid token passes and one signed with another key is invalid (null)", async () => {
  const good = await signer();
  const other = await signer();
  const issuer = serveIssuer(good.jwks);
  assert.equal((await validateJwt(await good.sign(), issuer, CLIENT))?.sub, "subject-1");
  assert.equal(await validateJwt(await other.sign(), issuer, CLIENT), null);
  assert.equal(await validateJwt(await good.sign({ azp: "another-client" }), issuer, CLIENT), null);
});

test("an unreachable issuer with nothing cached throws OidcUnavailableError, not null", async () => {
  const good = await signer();
  const issuer = serveIssuer(good.jwks);
  upstream.down = true;
  const token = await good.sign();
  await assert.rejects(validateJwt(token, issuer, CLIENT), OidcUnavailableError);
  // Not asked again right away: the next request is answered without a wait.
  const before = upstream.calls.length;
  await assert.rejects(validateJwt(token, issuer, CLIENT), OidcUnavailableError);
  assert.equal(upstream.calls.length, before);
  // Once the issuer answers again and the pause is over, the token passes.
  upstream.down = false;
  clock += 31_000;
  assert.equal((await validateJwt(token, issuer, CLIENT))?.sub, "subject-1");
});

test("a key set that cannot be fetched is unavailable, not an invalid token", async () => {
  const good = await signer();
  const issuer = serveIssuer(good.jwks);
  upstream.jwksStatus = 502;
  await assert.rejects(validateJwt(await good.sign(), issuer, CLIENT), OidcUnavailableError);
});

test("when a refresh fails, the last good discovery document and keys are kept", async () => {
  const good = await signer();
  const other = await signer();
  const issuer = serveIssuer(good.jwks);
  const token = await good.sign();
  assert.ok(await validateJwt(token, issuer, CLIENT));
  // Both caches are stale (discovery after an hour, the keys after ten minutes)
  // and the issuer is down, as during a restart of Keycloak or Traefik.
  clock += 2 * 3600 * 1000;
  upstream.down = true;
  upstream.calls = [];
  assert.equal((await validateJwt(token, issuer, CLIENT))?.sub, "subject-1");
  assert.ok(upstream.calls.length > 0, "a refresh was tried");
  // An invalid token is still invalid during the outage.
  assert.equal(await validateJwt(await other.sign(), issuer, CLIENT), null);
  assert.equal((await validateJwt(token, issuer, CLIENT))?.sub, "subject-1");
});

test("a token signed with a key the issuer added while it cannot be reached is unavailable, not invalid", async () => {
  const kept = await signer("k1");
  const rotated = await signer("k2");
  const issuer = serveIssuer(kept.jwks);
  const keptToken = await kept.sign();
  assert.ok(await validateJwt(keptToken, issuer, CLIENT));
  // The keys are still fresh, but jose's 30 s cooldown is over, so the new
  // key id makes it refetch the key set, and the issuer is down.
  clock += 31_000;
  upstream.down = true;
  upstream.calls = [];
  const rotatedToken = await rotated.sign();
  await assert.rejects(validateJwt(rotatedToken, issuer, CLIENT), OidcUnavailableError);
  assert.ok(upstream.calls.length > 0, "a refresh was tried");
  // During the pause after the failure: still unavailable, without asking the issuer.
  upstream.calls = [];
  await assert.rejects(validateJwt(rotatedToken, issuer, CLIENT), OidcUnavailableError);
  assert.equal(upstream.calls.length, 0);
  // A token under a kept key is still checked: valid passes, a forged one is invalid.
  assert.equal((await validateJwt(keptToken, issuer, CLIENT))?.sub, "subject-1");
  const forged = await signer("k1");
  assert.equal(await validateJwt(await forged.sign(), issuer, CLIENT), null);
});

test("the unavailable answer is a coded 503 with Retry-After", () => {
  assert.equal(AUTH_UNAVAILABLE.status, 503);
  assert.ok(Number(AUTH_UNAVAILABLE.retryAfter) > 0);
  assert.equal(AUTH_UNAVAILABLE.body.code, "authUnavailable");
});
