import { headers } from "next/headers";
import { jwtVerify, type JWTPayload, type JWTVerifyGetKey } from "jose";
import { db } from "@/lib/db/client";
import { users, accounts } from "@/lib/db/schema";
import { eq, isNull, and } from "drizzle-orm";
import { CodedHttpError, RetryLaterError } from "@/lib/api/http-error";
import { ISSUER_RETRY_MS, ISSUER_TIMEOUT_MS, IssuerUnavailableError, keysKeptOnFailure } from "@/lib/auth/issuer-keys";

// Bearer auth for the MCP server, which forwards the user's upstream access
// token to this API. The one configured OIDC issuer is trusted (the KEYCLOAK_*
// env names are historical; any OIDC issuer works). A token is accepted when:
//  - its signature verifies against the issuer's JWKS (jose: alg from the key,
//    no alg:none, unknown `kid` triggers one rate-limited JWKS refetch),
//  - `iss` is the Keycloak issuer and `exp` is present and in the future,
//  - `aud` or `azp` is one of our clients,
//  - `sub` is linked to a live user through an `accounts` row of the SAME
//    provider (so a subject from another issuer can never match).
// A token that passes everything but the last has a Keycloak account and no
// app account: the row is made by the first sign-in on the website, and the
// MCP's own sign-in never makes one. That is answered with the coded 403
// accountNotLinked, which tells the user what to do, instead of a bare
// 401 the AI could only pass on as "Unauthorized". No account is made here.
// When the issuer's keys cannot be fetched (Keycloak or Traefik restarting)
// and no earlier copy is at hand, the token is not checked at all: that is the
// coded 503 authUnavailable with Retry-After, never a 401 (issuer-keys.ts).

const PROVIDER_ID = "keycloak";
const ISSUER = process.env.AUTH_KEYCLOAK_ISSUER;

// Clients whose tokens are accepted: the web app's and the MCP server's.
// Keycloak puts "account" in aud of every token in the realm, so accepting it
// Let a token from any client in, e.g. admin-cli with direct grants. The
// authorized party (azp, the client that got the token) must be one of ours.
const ACCEPTED_CLIENTS = [
  process.env.AUTH_KEYCLOAK_ID,
  process.env.MCP_KEYCLOAK_CLIENT_ID,
].filter((c): c is string => Boolean(c));

// The discovery document is read once: jwks_uri does not change while the app
// runs, so the first good answer is kept for good.
let jwks: JWTVerifyGetKey | null = null;
let discoveryFailedAt = Number.NEGATIVE_INFINITY;

function authUnavailable(): RetryLaterError {
  return new RetryLaterError("authUnavailable", ISSUER_RETRY_MS / 1000);
}

/** The issuer's keys; throws the coded 503 authUnavailable when discovery cannot be read. */
async function getJwks(issuer: string): Promise<JWTVerifyGetKey> {
  if (jwks) return jwks;
  // A dead issuer must not stall every request with a timeout.
  if (Date.now() - discoveryFailedAt < ISSUER_RETRY_MS) throw authUnavailable();
  try {
    const res = await fetch(`${issuer}/.well-known/openid-configuration`, {
      signal: AbortSignal.timeout(ISSUER_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`discovery ${res.status}`);
    const { jwks_uri } = (await res.json()) as { jwks_uri?: string };
    if (!jwks_uri) throw new Error("discovery without jwks_uri");
    jwks = keysKeptOnFailure(jwks_uri);
    return jwks;
  } catch (e) {
    discoveryFailedAt = Date.now();
    console.error("[bearer] OIDC discovery failed", (e as Error).message);
    throw authUnavailable();
  }
}

export function audienceMatches(payload: JWTPayload): boolean {
  const azp = typeof payload.azp === "string" ? payload.azp : undefined;
  if (azp !== undefined) return ACCEPTED_CLIENTS.includes(azp);
  // No azp (not issued by Keycloak's token endpoint): one of our clients must
  // be the audience.
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  return audiences.some((a) => typeof a === "string" && ACCEPTED_CLIENTS.includes(a));
}

// A bearer token is what an MCP client (claude.ai, chatgpt.com) holds for the
// user. It lets the client play and run a campaign as that user, nothing more:
// it never carries admin rights. Before, an admin's token was enough
// to rewrite game data and the wiki through the API, which no MCP tool does.
export interface BearerSession {
  user: {
    id: string;
    isAdmin: false;
  };
}

/** Where a user signs in on the website: AUTH_URL's origin. */
function siteForSignIn(): string {
  try {
    const url = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL;
    if (url) return new URL(url).origin;
  } catch {
    // Not a URL: fall back to the words below.
  }
  return "the app's website";
}

/**
 * The user a valid bearer token stands for, or null when there is no usable
 * token. Throws CodedHttpError accountNotLinked (403) for a valid token whose
 * Keycloak subject has no app account yet, and RetryLaterError authUnavailable
 * (503) when the token cannot be checked because the issuer's keys are
 * unavailable.
 */
export async function bearerAuth(): Promise<BearerSession | null> {
  const authHeader = (await headers()).get("authorization");
  if (!authHeader?.startsWith("Bearer ") || !ISSUER) return null;
  const token = authHeader.slice(7);

  const keySet = await getJwks(ISSUER);

  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(token, keySet, {
      issuer: ISSUER,
      requiredClaims: ["exp", "sub"],
    }));
  } catch (e) {
    if (e instanceof IssuerUnavailableError) {
      console.error("[bearer] signing keys unavailable, token not checked", e.message);
      throw authUnavailable();
    }
    console.warn("[bearer] token rejected", (e as Error).message);
    return null;
  }

  if (!audienceMatches(payload)) {
    console.warn("[bearer] aud/azp mismatch", { aud: payload.aud, azp: payload.azp });
    return null;
  }

  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .innerJoin(accounts, eq(accounts.userId, users.id))
    .where(
      and(
        eq(accounts.provider, PROVIDER_ID),
        eq(accounts.providerAccountId, payload.sub as string),
        isNull(users.deletedAt),
      ),
    )
    .limit(1);

  if (!user) {
    console.warn("[bearer] no linked user for this Keycloak subject");
    throw new CodedHttpError(403, "accountNotLinked", { site: siteForSignIn() });
  }

  return { user: { id: user.id, isAdmin: false } };
}
