import { createHash } from "node:crypto";
import type { JWT } from "next-auth/jwt";

// How long an app session may live, and whether Keycloak still knows it.
//
// The session is a JWT in a cookie that Auth.js re-encrypts with a fresh
// 24-hour expiry on every read, so a session in use never ended, and nothing
// done in Keycloak reached it: disabling or deleting the user, "sign out
// everywhere", an admin ending the session. Two rules end it now.
//
//  1. An absolute lifetime: 30 days after sign-in the user signs in again
//     (authTime, set at sign-in).
//  2. At most every 5 minutes, the jwt callback refreshes the session's
//     Keycloak refresh token. Keycloak refuses it (invalid_grant) when the
//     user is disabled or deleted or the session was ended, and the app
//     session ends with it. Between checks nothing is asked, so a request
//     waits on Keycloak at most once in 5 minutes per session.
//
// A refresh token also expires by itself, at Keycloak's SSO idle time after
// it was issued or at the SSO session's maximum. The realm's SSO times are set
// to the app's own (24 hours without use, 30 days at most), so an expired
// token means the session would have ended anyway, and the app session ends
// at the next request, without asking Keycloak. Were the token not checked, a
// session idle past Keycloak's own times would go on unchecked until its
// absolute lifetime, and nothing done in Keycloak would reach it again. A
// token whose exp cannot be read is sent, and Keycloak's answer decides.
//
// Auth.js writes the cookie only on /api/auth/session (page loads, tab
// focus); a route that calls auth() reads the cookie and drops changes. A
// newer refresh token therefore lives in this process (by session id) as well
// as in the next cookie written, so the check neither repeats on every API
// call nor falls back to the older token in the cookie.

/** Absolute lifetime of an app session, from sign-in. */
export const SESSION_MAX_AGE_S = 30 * 24 * 60 * 60;
/** How often a session's Keycloak session is asked about at most. */
export const KEYCLOAK_CHECK_EVERY_MS = 5 * 60 * 1000;

const UPSTREAM_TIMEOUT_MS = 3000;
const MAX_CHAINS = 10_000;

export type SessionVerdict = "ok" | "ended";

export interface KeycloakClient {
  issuer: string | undefined;
  clientId: string | undefined;
  clientSecret: string | undefined;
}

export interface SessionCheckDeps {
  now: () => number;
  fetch: typeof fetch;
  keycloak: KeycloakClient;
}

const defaultDeps = (): SessionCheckDeps => ({
  now: Date.now,
  fetch,
  keycloak: {
    issuer: process.env.AUTH_KEYCLOAK_ISSUER,
    clientId: process.env.AUTH_KEYCLOAK_ID,
    clientSecret: process.env.AUTH_KEYCLOAK_SECRET,
  },
});

/**
 * Has the session outlived its absolute lifetime? A session from before
 * authTime existed starts counting now.
 */
export function outlivedSignIn(token: JWT, nowS: number = Math.floor(Date.now() / 1000)): boolean {
  if (typeof token.authTime !== "number") {
    token.authTime = nowS;
    return false;
  }
  return nowS - token.authTime > SESSION_MAX_AGE_S;
}

interface Chain {
  /** When Keycloak was last asked (or the token last found unaskable), ms. */
  checkedAt: number;
  /** The newest refresh token of this session. */
  refreshToken: string;
  ended: boolean;
}

const chains = new Map<string, Chain>();
const inflight = new Map<string, Promise<void>>();

function chainKey(token: JWT): string | null {
  if (typeof token.sid === "string" && token.sid) return `sid:${token.sid}`;
  // Sessions from before sid: the refresh token in the cookie names them until
  // a newer one is written there.
  if (typeof token.keycloakRefreshToken !== "string") return null;
  return `rt:${createHash("sha256").update(token.keycloakRefreshToken).digest("hex").slice(0, 32)}`;
}

function remember(key: string, chain: Chain): void {
  chains.delete(key);
  chains.set(key, chain);
  if (chains.size > MAX_CHAINS) chains.delete(chains.keys().next().value as string);
}

/** The exp of a Keycloak refresh token (a JWT), in ms, or null if it cannot be read. */
function refreshExpiry(refreshToken: string): number | null {
  const payload = refreshToken.split(".")[1];
  if (!payload) return null;
  try {
    const { exp } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { exp?: unknown };
    return typeof exp === "number" ? exp * 1000 : null;
  } catch {
    return null; // not a JWT: nothing to tell from it
  }
}

/** Is the refresh token past its exp? One whose exp cannot be read is not: Keycloak decides. */
function expired(refreshToken: string, nowMs: number): boolean {
  const exp = refreshExpiry(refreshToken);
  return exp !== null && exp <= nowMs;
}

type RefreshOutcome = { kind: "refreshed"; refreshToken: string } | { kind: "ended" } | { kind: "unknown" };

async function refresh(refreshToken: string, deps: SessionCheckDeps): Promise<RefreshOutcome> {
  const { issuer, clientId, clientSecret } = deps.keycloak;
  try {
    const res = await deps.fetch(`${issuer}/protocol/openid-connect/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: clientId ?? "",
        client_secret: clientSecret ?? "",
      }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    const body = (await res.json().catch(() => ({}))) as { refresh_token?: unknown; error?: unknown };
    if (res.ok) {
      return { kind: "refreshed", refreshToken: typeof body.refresh_token === "string" ? body.refresh_token : refreshToken };
    }
    if (body.error === "invalid_grant") return { kind: "ended" };
    // invalid_client and the like: the app's own client is misconfigured, which
    // must not sign everybody out.
    console.error("[auth] Keycloak session check failed", res.status, typeof body.error === "string" ? body.error : "");
    return { kind: "unknown" };
  } catch (e) {
    console.warn("[auth] Keycloak session check did not answer", (e as Error).message);
    return { kind: "unknown" };
  }
}

/**
 * Asks Keycloak, at most every 5 minutes, whether the session behind the
 * token still lives. Writes the newest refresh token and the time of the
 * check into the token. "ended" means Keycloak ended the session (or the user
 * is disabled or gone), or the newest refresh token is past its exp, and the
 * app session must end too. Keycloak not answering keeps the session.
 */
export async function checkKeycloakSession(token: JWT, deps: SessionCheckDeps = defaultDeps()): Promise<SessionVerdict> {
  const cookieToken = token.keycloakRefreshToken;
  if (typeof cookieToken !== "string" || !cookieToken) return "ok"; // a password session, or one made before sign-in sessions were checked
  const { issuer, clientId, clientSecret } = deps.keycloak;
  if (!issuer || !clientId || !clientSecret) return "ok";
  const key = chainKey(token);
  if (!key) return "ok";

  const known = chains.get(key);
  const cookieCheckedAt = typeof token.kcCheckedAt === "number" ? token.kcCheckedAt : 0;
  // The cookie may be newer than this process's memory (written after a restart).
  const chain: Chain = known && known.checkedAt >= cookieCheckedAt
    ? known
    : { checkedAt: cookieCheckedAt, refreshToken: cookieToken, ended: known?.ended ?? false };
  if (chain !== known) remember(key, chain);

  if (!chain.ended && expired(chain.refreshToken, deps.now())) {
    // Checked on every request, so it is never 5 minutes late (see the top of the file).
    chain.ended = true;
    console.info("[auth] The Keycloak refresh token has expired, so the app session ends", { user: token.id });
  }

  if (!chain.ended && deps.now() - chain.checkedAt >= KEYCLOAK_CHECK_EVERY_MS) {
    let pending = inflight.get(key);
    if (!pending) {
      pending = (async () => {
        const outcome = await refresh(chain.refreshToken, deps);
        chain.checkedAt = deps.now();
        if (outcome.kind === "refreshed") chain.refreshToken = outcome.refreshToken;
        if (outcome.kind === "ended") {
          chain.ended = true;
          console.info("[auth] Keycloak ended the session, so the app session ends", { user: token.id });
        }
      })().finally(() => inflight.delete(key));
      inflight.set(key, pending);
    }
    await pending;
  }

  if (chain.ended) return "ended";
  token.keycloakRefreshToken = chain.refreshToken;
  token.kcCheckedAt = chain.checkedAt;
  return "ok";
}

/** The newest refresh token of the session, for ending it in Keycloak at sign-out. */
export function latestRefreshToken(token: JWT | null | undefined): string | undefined {
  if (!token) return undefined;
  const key = chainKey(token);
  return (key ? chains.get(key)?.refreshToken : undefined) ?? token.keycloakRefreshToken;
}

/** After sign-out: any other copy of the cookie in this process ends at its next request. */
export function forgetSession(token: JWT | null | undefined): void {
  if (!token) return;
  const key = chainKey(token);
  const chain = key ? chains.get(key) : undefined;
  if (key && chain) remember(key, { ...chain, ended: true });
  else if (key && typeof token.keycloakRefreshToken === "string") {
    remember(key, { checkedAt: 0, refreshToken: token.keycloakRefreshToken, ended: true });
  }
}
