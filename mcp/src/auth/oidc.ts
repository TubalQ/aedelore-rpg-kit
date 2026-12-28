import { createLocalJWKSet, createRemoteJWKSet, customFetch, errors, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from "jose";
import { logger } from "../logger.js";

interface OidcConfig {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  userinfo_endpoint?: string;
  [key: string]: unknown;
}

interface OidcCacheEntry {
  config: OidcConfig;
  fetchedAt: number;
}

const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
// An unreachable issuer must fail fast, not hang the authorize page or a tool call.
const UPSTREAM_TIMEOUT_MS = 5000;
// After a failed fetch of the discovery document or the keys, the issuer is not
// asked again for this long: the last good copy is used meanwhile, or, without
// one, the answer is 503 at once instead of a wait for the timeout per request.
const RETRY_AFTER_FAILURE_MS = 30_000;
export const AUTH_RETRY_AFTER_SECONDS = RETRY_AFTER_FAILURE_MS / 1000;
const configCache = new Map<string, OidcCacheEntry>();
const discoveryFailedAt = new Map<string, number>();
const jwksCache = new Map<string, JWTVerifyGetKey>();

/**
 * The issuer's discovery document or signing keys could not be fetched, and
 * no earlier copy is at hand. Nothing is known about the token then: it is
 * neither valid nor invalid, and the caller answers 503, never 401.
 */
export class OidcUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "OidcUnavailableError";
  }
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function fetchDiscovery(issuerUrl: string): Promise<OidcConfig> {
  const url = issuerUrl.replace(/\/+$/, "") + "/.well-known/openid-configuration";
  const res = await fetch(url, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  if (!res.ok) {
    throw new Error(`OIDC discovery failed: ${res.status} ${res.statusText}`);
  }
  const config = (await res.json()) as OidcConfig;
  if (!config || typeof config.jwks_uri !== "string") throw new Error("OIDC discovery without jwks_uri");
  return config;
}

/**
 * Fetch and cache the OpenID Connect discovery document. When a refresh
 * fails, the last good document is kept; without one this throws
 * OidcUnavailableError.
 */
export async function discoverOidc(issuerUrl: string): Promise<OidcConfig> {
  const cached = configCache.get(issuerUrl);
  const now = Date.now();
  if (cached && now - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.config;
  }
  const failedAt = discoveryFailedAt.get(issuerUrl);
  if (failedAt !== undefined && now - failedAt < RETRY_AFTER_FAILURE_MS) {
    if (cached) return cached.config;
    throw new OidcUnavailableError("OIDC discovery failed moments ago and is not retried yet");
  }

  try {
    const config = await fetchDiscovery(issuerUrl);
    configCache.set(issuerUrl, { config, fetchedAt: Date.now() });
    discoveryFailedAt.delete(issuerUrl);
    return config;
  } catch (err) {
    discoveryFailedAt.set(issuerUrl, Date.now());
    if (cached) {
      logger.warn({ err: errorText(err) }, "[oidc] discovery refresh failed, the last good document is kept");
      return cached.config;
    }
    throw new OidcUnavailableError(`OIDC discovery failed: ${errorText(err)}`, { cause: err });
  }
}

/**
 * jose's fetch for the key set, with every way of not getting one (no answer,
 * a timeout, a status other than 200, a body that is not a key set) turned
 * into OidcUnavailableError, so it can be told apart from a bad token.
 */
async function fetchKeySet(url: string, init: { headers: Headers; method: "GET"; redirect: "manual"; signal: AbortSignal }): Promise<Response> {
  let text: string;
  try {
    const res = await fetch(url, init);
    if (res.status !== 200) throw new Error(`answered ${res.status}`);
    text = await res.text();
  } catch (err) {
    throw new OidcUnavailableError(`JWKS fetch failed: ${errorText(err)}`, { cause: err });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new OidcUnavailableError("JWKS answer is not JSON", { cause: err });
  }
  if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as { keys?: unknown }).keys)) {
    throw new OidcUnavailableError("JWKS answer is not a key set");
  }
  return new Response(text, { status: 200, headers: { "content-type": "application/json" } });
}

/**
 * The key for a token from the last good keys while the issuer cannot be
 * reached. A token whose key id is not among them was signed with a key the
 * issuer may have added since: it cannot be checked, so it is unavailable
 * (503), not invalid (401).
 */
async function fromKeptKeys(kept: JWTVerifyGetKey, ...args: Parameters<JWTVerifyGetKey>): Promise<Awaited<ReturnType<JWTVerifyGetKey>>> {
  try {
    return await kept(...args);
  } catch (err) {
    if (err instanceof errors.JWKSNoMatchingKey) {
      throw new OidcUnavailableError("the token's key is not among the kept keys and the issuer cannot be reached", { cause: err });
    }
    throw err;
  }
}

/**
 * The issuer's signing keys, kept when a refetch fails (stale while error):
 * jose's remote set keeps its last good keys but throws when a refetch of a
 * stale set fails, so the last keys are used here instead, and the issuer is
 * left alone for RETRY_AFTER_FAILURE_MS. Without any keys yet, or for a token
 * whose key id is not among the kept keys, a failure throws
 * OidcUnavailableError.
 */
export function keysKeptOnFailure(jwksUri: string): JWTVerifyGetKey {
  const remote = createRemoteJWKSet(new URL(jwksUri), {
    timeoutDuration: UPSTREAM_TIMEOUT_MS,
    [customFetch]: fetchKeySet,
  });
  let failedAt = Number.NEGATIVE_INFINITY;
  let lastGood: JWTVerifyGetKey | null = null;
  return async (header, token) => {
    if (Date.now() - failedAt < RETRY_AFTER_FAILURE_MS) {
      if (lastGood) return fromKeptKeys(lastGood, header, token);
      throw new OidcUnavailableError("JWKS fetch failed moments ago and is not retried yet");
    }
    try {
      return await remote(header, token);
    } catch (err) {
      if (!(err instanceof OidcUnavailableError)) throw err;
      failedAt = Date.now();
      const keys = remote.jwks();
      if (!keys) throw err;
      logger.warn({ err: err.message }, "[oidc] JWKS refresh failed, the last good keys are kept");
      lastGood = createLocalJWKSet(keys);
      return fromKeptKeys(lastGood, header, token);
    }
  };
}

/**
 * Validate a JWT using the issuer's JWKS endpoint.
 * Returns the decoded payload on success, null for a token that is not valid.
 * Throws OidcUnavailableError when the issuer's discovery document or keys
 * cannot be fetched and no earlier copy is at hand: the token is then neither
 * valid nor invalid, and the caller answers with a temporary error.
 */
export async function validateJwt(
  token: string,
  issuerUrl: string,
  clientId: string,
): Promise<JWTPayload | null> {
  const config = await discoverOidc(issuerUrl);
  try {
    let jwks = jwksCache.get(config.jwks_uri);
    if (!jwks) {
      jwks = keysKeptOnFailure(config.jwks_uri);
      jwksCache.set(config.jwks_uri, jwks);
    }

    const { payload } = await jwtVerify(token, jwks, {
      issuer: issuerUrl,
    });

    // Bind the token to THIS client. The issuer puts the client id in `aud` (and/or `azp`),
    // NOT the resource URL, so true resource-audience binding (RFC 8707) is not possible:
    // binding to the client_id of a single confidential client is the right boundary.
    // Signature and issuer are already verified by jwtVerify (jose, JWKS, so no alg:none).
    const azp = payload.azp as string | undefined;
    const aud = payload.aud;
    const audMatch =
      aud === clientId ||
      (Array.isArray(aud) && aud.includes(clientId)) ||
      azp === clientId;

    if (!audMatch) {
      logger.warn({ aud, azp, expected: clientId }, "[oidc] JWT aud/azp mismatch");
      return null;
    }

    return payload;
  } catch (err) {
    if (err instanceof OidcUnavailableError) {
      logger.error({ err: err.message }, "[oidc] signing keys unavailable, token not checked");
      throw err;
    }
    logger.warn({ err }, "[oidc] JWT validation failed");
    return null;
  }
}

/**
 * The answer when a token could not be checked because the issuer's keys are
 * unavailable: 503 with Retry-After and a code, and no WWW-Authenticate
 * challenge, so the client keeps its token and tries again instead of sending
 * the user through a new sign-in that cannot work either.
 */
export const AUTH_UNAVAILABLE = {
  status: 503,
  retryAfter: String(AUTH_RETRY_AFTER_SECONDS),
  body: {
    error: "The sign-in service did not answer, so the access token could not be checked. Try again shortly.",
    code: "authUnavailable",
  },
} as const;

export interface TokenResponse {
  access_token: string;
  id_token?: string;
  refresh_token?: string;
  token_type: string;
  expires_in?: number;
  [key: string]: unknown;
}

/**
 * Exchange an authorization code for tokens at the Keycloak token endpoint.
 */
export async function exchangeCode(
  issuerUrl: string,
  clientId: string,
  clientSecret: string,
  code: string,
  redirectUri: string,
  codeVerifier: string,
): Promise<TokenResponse> {
  const config = await discoverOidc(issuerUrl);

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: clientId,
    client_secret: clientSecret,
    code,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
  });

  const res = await fetch(config.token_endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Token exchange failed: ${res.status} ${text}`);
  }

  return (await res.json()) as TokenResponse;
}

/**
 * Refresh an access token at the upstream token endpoint (confidential client).
 */
/** The token endpoint answered with an error (as opposed to not answering at all). */
export class UpstreamTokenError extends Error {
  constructor(
    readonly status: number,
    readonly oauthError: string | undefined,
    body: string,
  ) {
    super(`Token refresh failed: ${status} ${body}`);
    this.name = "UpstreamTokenError";
  }
}

/**
 * What the client is told when a refresh fails. Only an answer from the
 * provider saying the grant is bad means the refresh token is dead; a timeout,
 * a network error or a 5xx is temporary, and the client must keep its token
 * and try again instead of sending the user through a new sign-in.
 */
export function refreshFailure(err: unknown): { status: number; body: { error: string; error_description: string } } {
  if (err instanceof UpstreamTokenError && err.status >= 400 && err.status < 500) {
    return { status: 400, body: { error: "invalid_grant", error_description: "Refresh token expired or revoked" } };
  }
  return {
    status: 503,
    body: { error: "temporarily_unavailable", error_description: "The sign-in service did not answer. Try again shortly." },
  };
}

export async function refreshTokens(
  issuerUrl: string,
  clientId: string,
  clientSecret: string,
  refreshToken: string,
): Promise<TokenResponse> {
  const config = await discoverOidc(issuerUrl);
  const res = await fetch(config.token_endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
    }).toString(),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!res.ok) {
    const text = await res.text();
    let oauthError: string | undefined;
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === "object" && "error" in parsed && typeof parsed.error === "string") oauthError = parsed.error;
    } catch {
      // Not JSON (a proxy error page): the status decides.
      oauthError = undefined;
    }
    throw new UpstreamTokenError(res.status, oauthError, text);
  }
  return (await res.json()) as TokenResponse;
}
