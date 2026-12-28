import { beforeEach, describe, expect, it, vi } from "vitest";
import type { JWT } from "next-auth/jwt";
import {
  KEYCLOAK_CHECK_EVERY_MS,
  SESSION_MAX_AGE_S,
  checkKeycloakSession,
  forgetSession,
  latestRefreshToken,
  outlivedSignIn,
  type SessionCheckDeps,
} from "./session-check";

// An app session ends 30 days after sign-in, and within 5 minutes
// of Keycloak ending its session (user disabled or deleted, signed out
// everywhere), without asking Keycloak on every request. A refresh token past
// its own exp ends the session at the next request: the realm keeps a session
// as long as the app does (24 hours without use, 30 days at most), so the
// token expires only when the app session would end anyway.

const T0 = Date.UTC(2026, 10, 28, 12, 0, 0);
const MIN = 60_000;

/** A refresh token shaped like Keycloak's: a JWT whose exp the check reads. */
function refreshToken(name: string, expMs: number): string {
  const part = (o: object): string => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${part({ alg: "HS512" })}.${part({ exp: Math.floor(expMs / 1000), jti: name })}.sig`;
}

let sids = 0;
function session(rt: string, checkedAt: number): JWT {
  sids += 1;
  return { id: "u1", sid: `sid-${sids}`, keycloakRefreshToken: rt, kcCheckedAt: checkedAt };
}

interface Keycloak {
  deps: SessionCheckDeps;
  calls: URLSearchParams[];
  answer: (body: URLSearchParams) => Response | Promise<Response>;
  clock: { now: number };
}

const json = (status: number, body: object): Response => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** A stand-in for Keycloak's token endpoint, with its own clock. */
function keycloak(): Keycloak {
  const calls: URLSearchParams[] = [];
  const clock = { now: T0 };
  const kc: Keycloak = {
    calls,
    clock,
    answer: () => json(500, {}),
    deps: {
      now: () => clock.now,
      fetch: async (_url, init) => {
        const body = new URLSearchParams(String(init?.body));
        calls.push(body);
        return kc.answer(body);
      },
      keycloak: { issuer: "https://kc.example/realms/r", clientId: "app", clientSecret: "secret" },
    },
  };
  return kc;
}

beforeEach(() => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("the absolute lifetime", () => {
  const now = Math.floor(T0 / 1000);

  it("ends a session 30 days after sign-in", () => {
    expect(outlivedSignIn({ authTime: now - SESSION_MAX_AGE_S - 1 }, now)).toBe(true);
    expect(outlivedSignIn({ authTime: now - SESSION_MAX_AGE_S + 60 }, now)).toBe(false);
  });

  it("starts counting now for a session from before the lifetime existed", () => {
    const token: JWT = {};
    expect(outlivedSignIn(token, now)).toBe(false);
    expect(token.authTime).toBe(now);
  });
});

describe("asking Keycloak whether the session lives", () => {
  it("does not ask again within 5 minutes", async () => {
    const kc = keycloak();
    const token = session(refreshToken("a", T0 + 30 * MIN), T0 - KEYCLOAK_CHECK_EVERY_MS + MIN);
    expect(await checkKeycloakSession(token, kc.deps)).toBe("ok");
    expect(kc.calls).toHaveLength(0);
  });

  it("ends the session when Keycloak refuses a refresh token that has not expired", async () => {
    const kc = keycloak();
    kc.answer = () => json(400, { error: "invalid_grant", error_description: "Session not active" });
    const token = session(refreshToken("a", T0 + 20 * MIN), T0 - 6 * MIN);
    expect(await checkKeycloakSession(token, kc.deps)).toBe("ended");
    expect(kc.calls[0].get("grant_type")).toBe("refresh_token");
    expect(kc.calls[0].get("client_secret")).toBe("secret");

    // Every further request with the same cookie ends at once, without asking.
    kc.clock.now += MIN;
    expect(await checkKeycloakSession({ ...token, kcCheckedAt: T0 - 6 * MIN }, kc.deps)).toBe("ended");
    expect(kc.calls).toHaveLength(1);
  });

  it("keeps the session, with the newest refresh token, while Keycloak refreshes it", async () => {
    const kc = keycloak();
    const fresh = refreshToken("b", T0 + 30 * MIN);
    kc.answer = () => json(200, { access_token: "x", refresh_token: fresh });
    const cookie = session(refreshToken("a", T0 + 20 * MIN), T0 - 6 * MIN);
    const token = { ...cookie };
    expect(await checkKeycloakSession(token, kc.deps)).toBe("ok");
    expect(token.keycloakRefreshToken).toBe(fresh);
    expect(token.kcCheckedAt).toBe(T0);

    // An API route reads the old cookie again: nothing is asked, and the newer token is known.
    kc.clock.now += 2 * MIN;
    const again = { ...cookie };
    expect(await checkKeycloakSession(again, kc.deps)).toBe("ok");
    expect(kc.calls).toHaveLength(1);
    expect(again.keycloakRefreshToken).toBe(fresh);
    expect(latestRefreshToken(cookie)).toBe(fresh);
  });

  it("goes on with the newest token after the cookie's own has expired", async () => {
    const kc = keycloak();
    const second = refreshToken("b", T0 + 30 * MIN);
    kc.answer = () => json(200, { refresh_token: second });
    const cookie = session(refreshToken("a", T0 + 4 * MIN), T0 - 6 * MIN);
    await checkKeycloakSession({ ...cookie }, kc.deps);

    kc.clock.now += 10 * MIN; // the cookie's token is past its exp, the newer one is not
    kc.answer = () => json(200, { refresh_token: refreshToken("c", T0 + 40 * MIN) });
    expect(await checkKeycloakSession({ ...cookie }, kc.deps)).toBe("ok");
    expect(kc.calls.map((c) => c.get("refresh_token"))).toEqual([cookie.keycloakRefreshToken, second]);
  });

  it("ends the session when its refresh token is past its exp, without asking", async () => {
    const kc = keycloak();
    kc.answer = () => json(200, { refresh_token: refreshToken("b", T0 + 30 * MIN) });
    const cookie = session(refreshToken("a", T0 - MIN), T0 - 40 * MIN);
    expect(await checkKeycloakSession({ ...cookie }, kc.deps)).toBe("ended");
    expect(kc.calls).toHaveLength(0);
    expect(console.info).toHaveBeenCalledWith(expect.stringContaining("expired"), { user: "u1" });

    // Every further copy of the cookie ends too.
    kc.clock.now += MIN;
    expect(await checkKeycloakSession({ ...cookie }, kc.deps)).toBe("ended");
    expect(kc.calls).toHaveLength(0);
  });

  it("ends the session at the first request after the exp, even within 5 minutes of a check", async () => {
    const kc = keycloak();
    const cookie = session(refreshToken("a", T0 + 2 * MIN), T0 - MIN);
    expect(await checkKeycloakSession({ ...cookie }, kc.deps)).toBe("ok");
    kc.clock.now += 2 * MIN; // exactly the exp, 3 minutes after the last check
    expect(await checkKeycloakSession({ ...cookie }, kc.deps)).toBe("ended");
    expect(kc.calls).toHaveLength(0);
  });

  it("asks with a token that is still valid however long the session lay idle", async () => {
    // A phone on the table for an hour: the app's 2 hours and the realm's 24 hours both allow it.
    const kc = keycloak();
    const fresh = refreshToken("b", T0 + 24 * 60 * MIN);
    kc.answer = () => json(200, { refresh_token: fresh });
    const token = session(refreshToken("a", T0 + 23 * 60 * MIN), T0 - 60 * MIN);
    expect(await checkKeycloakSession(token, kc.deps)).toBe("ok");
    expect(kc.calls).toHaveLength(1);
    expect(token.keycloakRefreshToken).toBe(fresh);
  });

  it("asks with a token that expires in a moment, and Keycloak decides", async () => {
    const kc = keycloak();
    kc.answer = () => json(400, { error: "invalid_grant", error_description: "Token is not active" });
    const token = session(refreshToken("a", T0 + 1000), T0 - 6 * MIN);
    expect(await checkKeycloakSession(token, kc.deps)).toBe("ended");
    expect(kc.calls).toHaveLength(1);
  });

  it("asks with a refresh token whose exp cannot be read, and Keycloak decides", async () => {
    const kc = keycloak();
    const fresh = refreshToken("b", T0 + 30 * MIN);
    kc.answer = () => json(200, { refresh_token: fresh });
    const opaque = session("not-a-jwt", T0 - 6 * MIN);
    expect(await checkKeycloakSession(opaque, kc.deps)).toBe("ok");
    expect(kc.calls.map((c) => c.get("refresh_token"))).toEqual(["not-a-jwt"]);
    expect(opaque.keycloakRefreshToken).toBe(fresh);

    kc.answer = () => json(400, { error: "invalid_grant" });
    expect(await checkKeycloakSession(session("also.not-json.x", T0 - 6 * MIN), kc.deps)).toBe("ended");
  });

  it("keeps the session when Keycloak does not answer, and asks again 5 minutes later", async () => {
    const kc = keycloak();
    kc.answer = () => {
      throw new TypeError("fetch failed");
    };
    const cookie = session(refreshToken("a", T0 + 25 * MIN), T0 - 6 * MIN);
    expect(await checkKeycloakSession({ ...cookie }, kc.deps)).toBe("ok");
    kc.clock.now += MIN;
    expect(await checkKeycloakSession({ ...cookie }, kc.deps)).toBe("ok");
    expect(kc.calls).toHaveLength(1);
    kc.clock.now += KEYCLOAK_CHECK_EVERY_MS;
    kc.answer = () => json(503, {});
    expect(await checkKeycloakSession({ ...cookie }, kc.deps)).toBe("ok");
    expect(kc.calls).toHaveLength(2);
  });

  it("does not sign anyone out over the app's own client being refused", async () => {
    const kc = keycloak();
    kc.answer = () => json(401, { error: "invalid_client" });
    expect(await checkKeycloakSession(session(refreshToken("a", T0 + 20 * MIN), 0), kc.deps)).toBe("ok");
    expect(console.error).toHaveBeenCalled();
  });

  it("asks once for requests that arrive together", async () => {
    const kc = keycloak();
    let release: () => void = () => {};
    kc.answer = () => new Promise((resolve) => {
      release = () => resolve(json(200, { refresh_token: refreshToken("b", T0 + 30 * MIN) }));
    });
    const cookie = session(refreshToken("a", T0 + 20 * MIN), T0 - 6 * MIN);
    const both = Promise.all([checkKeycloakSession({ ...cookie }, kc.deps), checkKeycloakSession({ ...cookie }, kc.deps)]);
    await vi.waitFor(() => expect(kc.calls).toHaveLength(1));
    release();
    expect(await both).toEqual(["ok", "ok"]);
    expect(kc.calls).toHaveLength(1);
  });

  it("leaves a session without a refresh token alone (a password sign-in)", async () => {
    const kc = keycloak();
    expect(await checkKeycloakSession({ id: "u1", sid: "pw" }, kc.deps)).toBe("ok");
    expect(kc.calls).toHaveLength(0);
  });

  it("ends other copies of the cookie after sign-out", async () => {
    const kc = keycloak();
    const cookie = session(refreshToken("a", T0 + 20 * MIN), T0);
    expect(await checkKeycloakSession({ ...cookie }, kc.deps)).toBe("ok");
    forgetSession(cookie);
    expect(await checkKeycloakSession({ ...cookie }, kc.deps)).toBe("ended");
    expect(kc.calls).toHaveLength(0);
  });
});
