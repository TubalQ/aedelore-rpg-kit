import { beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { SignJWT, exportJWK, generateKeyPair, type JSONWebKeySet } from "jose";

// Someone who registers in Keycloak through an AI client's sign-in
// has a valid token but no app account (the website's first sign-in makes it).
// Every tool answered "Unauthorized"; now the answer says what to do.

const ISSUER = "https://kc.example/auth/realms/test";
const state = vi.hoisted(() => ({ token: "", jwks: { keys: [] } as JSONWebKeySet, rows: [] as Array<{ id: string }> }));

vi.mock("next/headers", () => ({ headers: async () => new Headers({ authorization: `Bearer ${state.token}` }) }));
vi.mock("@/lib/db/client", () => ({
  db: { select: () => ({ from: () => ({ innerJoin: () => ({ where: () => ({ limit: async () => state.rows }) }) }) }) },
}));
vi.mock("@/lib/auth/config", () => ({ auth: async () => null }));
vi.mock("jose", async (importOriginal) => {
  const real = await importOriginal<typeof import("jose")>();
  return { ...real, createRemoteJWKSet: () => real.createLocalJWKSet(state.jwks) };
});

describe("a valid bearer token without an app account", async () => {
  vi.stubEnv("AUTH_KEYCLOAK_ISSUER", ISSUER);
  vi.stubEnv("AUTH_KEYCLOAK_ID", "app-client");
  vi.stubEnv("MCP_KEYCLOAK_CLIENT_ID", "mcp-client");
  vi.stubEnv("AUTH_URL", "https://play.example/");
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ jwks_uri: `${ISSUER}/protocol/openid-connect/certs` })));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const { bearerAuth } = await import("./bearer");
  const { requireApiUser, withApi } = await import("@/lib/api/route-helpers");

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    state.jwks = { keys: [{ ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" }] };
    state.token = await new SignJWT({ azp: "mcp-client" })
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer(ISSUER)
      .setSubject("kc-subject-1")
      .setExpirationTime("5m")
      .sign(privateKey);
  });

  it("is answered with the coded 403 accountNotLinked, naming where to sign in", async () => {
    state.rows = [];
    await expect(bearerAuth()).rejects.toMatchObject({ status: 403, code: "accountNotLinked", params: { site: "https://play.example" } });

    const route = withApi(async (): Promise<NextResponse> => NextResponse.json(await requireApiUser()));
    const res = await route(new NextRequest("http://localhost/api/characters"), undefined);
    expect(res.status).toBe(403);
    const body = (await res.json()) as { code: string; error: string };
    expect(body.code).toBe("accountNotLinked");
    expect(body.error).toContain("Sign in once at https://play.example");
  });

  it("still stands for the linked user, never as admin", async () => {
    state.rows = [{ id: "u1" }];
    expect(await bearerAuth()).toEqual({ user: { id: "u1", isAdmin: false } });
  });
});
