import { createLocalJWKSet, createRemoteJWKSet, customFetch, errors, type JWTVerifyGetKey } from "jose";

// The signing keys of the token issuer (Keycloak), for bearerAuth. Not being
// able to fetch them says nothing about a token, so it is kept apart from a
// token that does not verify: IssuerUnavailableError, which bearerAuth answers
// with a temporary 503 instead of 401. The MCP server has the same logic in
// mcp/src/auth/oidc.ts (a package of its own, so not shared).

/** Timeout for one request to the issuer. */
export const ISSUER_TIMEOUT_MS = 3000;
/** After a failed fetch the issuer is left alone this long; the last good copy is used meanwhile. */
export const ISSUER_RETRY_MS = 30_000;

/**
 * The issuer's discovery document or keys could not be fetched and no earlier
 * copy is at hand.
 */
export class IssuerUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "IssuerUnavailableError";
  }
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * jose's fetch for the key set, with every way of not getting one (no answer,
 * a timeout, a status other than 200, a body that is not a key set) turned
 * into IssuerUnavailableError.
 */
async function fetchKeySet(
  url: string,
  init: { headers: Headers; method: "GET"; redirect: "manual"; signal: AbortSignal },
): Promise<Response> {
  let text: string;
  try {
    const res = await fetch(url, init);
    if (res.status !== 200) throw new Error(`answered ${res.status}`);
    text = await res.text();
  } catch (err) {
    throw new IssuerUnavailableError(`JWKS fetch failed: ${errorText(err)}`, { cause: err });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new IssuerUnavailableError("JWKS answer is not JSON", { cause: err });
  }
  if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as { keys?: unknown }).keys)) {
    throw new IssuerUnavailableError("JWKS answer is not a key set");
  }
  return new Response(text, { status: 200, headers: { "content-type": "application/json" } });
}

/**
 * The key for a token from the last good keys while the issuer cannot be
 * reached. A token whose key id is not among them was signed with a key the
 * issuer may have added since: it cannot be checked, so it is unavailable
 * (503), not invalid (401).
 */
async function fromKeptKeys(
  kept: JWTVerifyGetKey,
  ...args: Parameters<JWTVerifyGetKey>
): Promise<Awaited<ReturnType<JWTVerifyGetKey>>> {
  try {
    return await kept(...args);
  } catch (err) {
    if (err instanceof errors.JWKSNoMatchingKey) {
      throw new IssuerUnavailableError("the token's key is not among the kept keys and the issuer cannot be reached", {
        cause: err,
      });
    }
    throw err;
  }
}

/**
 * The issuer's signing keys, kept when a refetch fails (stale while error).
 * jose's remote set keeps its last good keys but throws when the refetch of a
 * stale set fails; here the last keys are used instead, and the issuer is not
 * asked again for ISSUER_RETRY_MS. Without any keys yet, or for a token whose
 * key id is not among the kept keys, a failure throws IssuerUnavailableError
 * (at once while the pause lasts).
 */
export function keysKeptOnFailure(jwksUri: string): JWTVerifyGetKey {
  const remote = createRemoteJWKSet(new URL(jwksUri), {
    timeoutDuration: ISSUER_TIMEOUT_MS,
    cooldownDuration: 30_000,
    cacheMaxAge: 60 * 60 * 1000,
    [customFetch]: fetchKeySet,
  });
  let failedAt = Number.NEGATIVE_INFINITY;
  let lastGood: JWTVerifyGetKey | null = null;
  return async (header, token) => {
    if (Date.now() - failedAt < ISSUER_RETRY_MS) {
      if (lastGood) return fromKeptKeys(lastGood, header, token);
      throw new IssuerUnavailableError("JWKS fetch failed moments ago and is not retried yet");
    }
    try {
      return await remote(header, token);
    } catch (err) {
      if (!(err instanceof IssuerUnavailableError)) throw err;
      failedAt = Date.now();
      const keys = remote.jwks();
      if (!keys) throw err;
      console.warn("[bearer] JWKS refresh failed, the last good keys are kept", err.message);
      lastGood = createLocalJWKSet(keys);
      return fromKeptKeys(lastGood, header, token);
    }
  };
}
