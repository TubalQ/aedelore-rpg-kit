import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { SignJWT, exportJWK, generateKeyPair, type JSONWebKeySet } from "jose";

// A bearer token is refused (401) only when it is not valid. When Keycloak or
// Traefik restarts and the issuer's keys cannot be fetched, the last good keys
// are used; without any, the answer is the coded 503 authUnavailable with
// Retry-After, so the MCP retries instead of reporting a signed-out user.

const ISSUER = "https://kc.example/realms/test";
const JWKS_URI = `${ISSUER}/protocol/openid-connect/certs`;
const state = vi.hoisted(() => ({
  token: "",
  rows: [{ id: "u1" }] as Array<{ id: string }>,
  down: false,
  jwksStatus: 200,
  jwks: { keys: [] } as { keys: unknown[] },
  calls: [] as string[],
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers({ authorization: `Bearer ${state.token}` }) }));
vi.mock("@/lib/db/client", () => ({
  db: { select: () => ({ from: () => ({ innerJoin: () => ({ where: () => ({ limit: async () => state.rows }) }) }) }) },
}));
vi.mock("@/lib/auth/config", () => ({ auth: async () => null }));

async function issuerFetch(input: string | URL | Request): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input);
  state.calls.push(url);
  if (state.down) throw new TypeError("fetch failed");
  if (url === `${ISSUER}/.well-known/openid-configuration`) return new Response(JSON.stringify({ jwks_uri: JWKS_URI }));
  if (url === JWKS_URI) return new Response(JSON.stringify(state.jwks), { status: state.jwksStatus });
  return new Response("not found", { status: 404 });
}

interface Signer {
  jwks: JSONWebKeySet;
  sign: () => Promise<string>;
}

async function signer(kid = "k1"): Promise<Signer> {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  return {
    jwks: { keys: [{ ...(await exportJWK(publicKey)), kid, alg: "RS256" }] },
    sign: () =>
      new SignJWT({ azp: "mcp-client" })
        .setProtectedHeader({ alg: "RS256", kid })
        .setIssuer(ISSUER)
        .setSubject("kc-subject-1")
        .setExpirationTime("3d")
        .sign(privateKey),
  };
}

/** A route that needs the user, run through withApi as every API route is. */
async function callRoute(): Promise<Response> {
  const { requireApiUser, withApi } = await import("@/lib/api/route-helpers");
  const route = withApi(async (): Promise<NextResponse> => NextResponse.json(await requireApiUser()), { gameData: false });
  return route(new NextRequest("http://localhost/api/characters"), undefined);
}

async function expectUnavailable(res: Response): Promise<void> {
  expect(res.status).toBe(503);
  expect(res.headers.get("Retry-After")).toBe("30");
  expect(res.headers.get("WWW-Authenticate")).toBeNull();
  expect(((await res.json()) as { code: string }).code).toBe("authUnavailable");
}

describe("bearer auth while the issuer cannot be reached", () => {
  let good: Signer;
  let other: Signer;
  let rotated: Signer;

  beforeAll(async () => {
    good = await signer();
    other = await signer();
    rotated = await signer("k2");
  });

  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.stubEnv("AUTH_KEYCLOAK_ISSUER", ISSUER);
    vi.stubEnv("AUTH_KEYCLOAK_ID", "app-client");
    vi.stubEnv("MCP_KEYCLOAK_CLIENT_ID", "mcp-client");
    vi.stubGlobal("fetch", issuerFetch);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    state.down = false;
    state.jwksStatus = 200;
    state.jwks = good.jwks;
    state.calls = [];
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("answers 503 authUnavailable with Retry-After and no challenge when discovery fails", async () => {
    state.down = true;
    state.token = await good.sign();
    await expectUnavailable(await callRoute());
    // The issuer is not asked again during the pause: no request waits for a timeout.
    const asked = state.calls.length;
    await expectUnavailable(await callRoute());
    expect(state.calls.length).toBe(asked);
  });

  it("answers 503 when the key set cannot be fetched and none was fetched before", async () => {
    state.jwksStatus = 502;
    state.token = await good.sign();
    await expectUnavailable(await callRoute());
  });

  it("keeps the last good keys when a refresh fails, and still refuses an invalid token with 401", async () => {
    state.token = await good.sign();
    expect((await callRoute()).status).toBe(200);

    // The key set is stale after an hour, and the issuer is down.
    vi.setSystemTime(Date.now() + 2 * 3600 * 1000);
    state.down = true;
    state.calls = [];
    const res = await callRoute();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "u1", isAdmin: false });
    expect(state.calls).toEqual([JWKS_URI]);

    state.token = await other.sign();
    const refused = await callRoute();
    expect(refused.status).toBe(401);
    expect(((await refused.json()) as { code: string }).code).toBe("unauthorized");
  });

  it("answers 503, not 401, for a token under a key the issuer added while it cannot be reached", async () => {
    state.token = await good.sign();
    expect((await callRoute()).status).toBe(200);

    // The keys are still fresh, but jose's 30 s cooldown is over, so the new
    // key id makes it refetch the key set, and the issuer is down.
    vi.setSystemTime(Date.now() + 31_000);
    state.down = true;
    state.calls = [];
    state.token = await rotated.sign();
    await expectUnavailable(await callRoute());
    expect(state.calls).toEqual([JWKS_URI]);

    // During the pause after the failure: still 503, without asking the issuer.
    state.calls = [];
    await expectUnavailable(await callRoute());
    expect(state.calls).toEqual([]);

    // A token under a kept key is still checked.
    state.token = await good.sign();
    expect((await callRoute()).status).toBe(200);
    state.token = await other.sign();
    expect((await callRoute()).status).toBe(401);
  });
});
