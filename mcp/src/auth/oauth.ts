import { Router, type Request, type Response } from "express";
import { generatePkce, verifyPkce } from "./pkce.js";
import { checkRateLimit } from "./rate-limit.js";
import { isAllowedRedirect } from "./redirect-uris.js";
import { AUTH_UNAVAILABLE, discoverOidc, exchangeCode, OidcUnavailableError, refreshFailure, refreshTokens, validateJwt, type TokenResponse } from "./oidc.js";
import { logger } from "../logger.js";
import { GAME } from "../prompts/game.js";

/** The MCP endpoints (profiles) this server answers on; see index.ts. */
export const MCP_PATHS = ["/mcp", "/mcp/play"] as const;

/** One upstream OIDC provider the MCP OAuth proxy can delegate to. */
export interface UpstreamProvider {
  id: string;
  label: string;
  issuerUrl: string;
  clientId: string;
  clientSecret: string;
}

export interface OAuthConfig {
  publicUrl: string;
  /** Ordered; the first is the primary/default. At least one is required. */
  providers: UpstreamProvider[];
  /** Exact callback URLs, or a prefix ending in "/*" (auth/redirect-uris.ts). */
  allowedRedirectUris: readonly string[];
}

// --- In-memory stores ---

interface AuthCodeEntry {
  token: string;
  /** Upstream refresh token, handed to the client prefixed with the provider id. */
  refreshToken?: string;
  providerId: string;
  /** Upstream access-token lifetime in seconds, passed on to the MCP client. */
  expiresIn: number;
  redirectUri: string;
  codeChallenge: string;
  expiresAt: number;
}

interface PkceStoreEntry {
  providerId: string;
  verifier: string;
  clientRedirectUri: string;
  clientState: string;
  codeChallenge: string;
  expiresAt: number;
}

const authCodes = new Map<string, AuthCodeEntry>();
const pkceStore = new Map<string, PkceStoreEntry>();

const CODE_TTL = 5 * 60 * 1000; // 5 minutes
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

function cleanupExpired(): void {
  const now = Date.now();
  for (const [key, entry] of authCodes) {
    if (now > entry.expiresAt) authCodes.delete(key);
  }
  for (const [key, entry] of pkceStore) {
    if (now > entry.expiresAt) pkceStore.delete(key);
  }
}

const cleanupTimer = setInterval(cleanupExpired, CLEANUP_INTERVAL_MS);
cleanupTimer.unref();

function escapeHtml(value: string): string {
  return value.replace(/[<>&"]/g, (c) =>
    ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c] as string,
  );
}

// --- Router ---

export function createOAuthRouter(config: OAuthConfig): Router {
  const router = Router();

  // RFC 8414 OAuth Authorization Server Metadata
  router.get("/.well-known/oauth-authorization-server", (_req: Request, res: Response) => {
    res.json({
      issuer: config.publicUrl,
      authorization_endpoint: config.publicUrl + "/mcp/oauth/authorize",
      token_endpoint: config.publicUrl + "/mcp/oauth/token",
      registration_endpoint: config.publicUrl + "/mcp/oauth/register",
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
    });
  });

  // RFC 9728 Protected Resource Metadata
  // One document per MCP endpoint (RFC 9728 path-suffixed form), plus the
  // bare path for /mcp. All share this authorization server.
  for (const path of MCP_PATHS) {
    const body = {
      resource: config.publicUrl + path,
      authorization_servers: [config.publicUrl],
      bearer_methods_supported: ["header"],
    };
    router.get(`/.well-known/oauth-protected-resource${path}`, (_req: Request, res: Response) => {
      res.json(body);
    });
    if (path === "/mcp") {
      router.get("/.well-known/oauth-protected-resource", (_req: Request, res: Response) => {
        res.json(body);
      });
    }
  }

  // Dynamic Client Registration
  router.post("/mcp/oauth/register", async (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, unknown>;
      const clientId = (body.client_id as string) || crypto.randomUUID();
      res.status(201).json({ ...body, client_id: clientId });
    } catch (err) {
      logger.warn({ err }, "[oauth] registration error");
      res.status(500).json({ error: "registration_failed" });
    }
  });

  // Authorization Endpoint
  router.get("/mcp/oauth/authorize", async (req: Request, res: Response) => {
    try {
      const ip = req.ip || req.socket.remoteAddress || "unknown";
      if (checkRateLimit(ip)) {
        logger.warn({ ip, kind: "signin" }, "[oauth] authorize rate limited");
        res.status(429).json({ error: "rate_limited" });
        return;
      }

      const {
        client_id,
        redirect_uri,
        state,
        code_challenge,
        code_challenge_method,
        scope,
        response_type,
      } = req.query as Record<string, string>;

      // Validate required params
      if (!client_id || !redirect_uri || !code_challenge) {
        res.status(400).json({ error: "invalid_request", error_description: "Missing required parameters" });
        return;
      }

      if (code_challenge_method && code_challenge_method !== "S256") {
        res.status(400).json({ error: "invalid_request", error_description: "Only S256 code_challenge_method is supported" });
        return;
      }

      if (response_type && response_type !== "code") {
        res.status(400).json({ error: "unsupported_response_type" });
        return;
      }

      // The exact callback URL of a known AI client. Comparing the
      // host only let any page on that site receive the code. The list is
      // checked for https when the setting is read (auth/redirect-uris.ts).
      if (!isAllowedRedirect(redirect_uri, config.allowedRedirectUris)) {
        res.status(400).json({ error: "invalid_request", error_description: "Redirect URI not allowed" });
        return;
      }
      const destination = escapeHtml(new URL(redirect_uri).host);

      // Build one upstream authorization URL per configured provider. Each gets
      // its own PKCE pair + state so the callback knows which provider to use.
      // allSettled: an unreachable issuer drops its button instead of taking the
      // whole sign-in page down with it.
      const results = await Promise.allSettled(
        config.providers.map(async (p) => {
          const oidcConfig = await discoverOidc(p.issuerUrl);
          const pkce = generatePkce();
          const oauthState = crypto.randomUUID();
          pkceStore.set(oauthState, {
            providerId: p.id,
            verifier: pkce.verifier,
            clientRedirectUri: redirect_uri,
            clientState: state || "",
            codeChallenge: code_challenge,
            expiresAt: Date.now() + CODE_TTL,
          });
          const authUrl = new URL(oidcConfig.authorization_endpoint);
          authUrl.searchParams.set("client_id", p.clientId);
          authUrl.searchParams.set("response_type", "code");
          authUrl.searchParams.set("scope", scope || "openid profile email");
          authUrl.searchParams.set("redirect_uri", config.publicUrl + "/mcp/oauth/oidc-callback");
          authUrl.searchParams.set("state", oauthState);
          authUrl.searchParams.set("code_challenge", pkce.challenge);
          authUrl.searchParams.set("code_challenge_method", "S256");
          return { label: escapeHtml(p.label), href: escapeHtml(authUrl.toString()) };
        }),
      );

      const buttons: string[] = [];
      results.forEach((r, i) => {
        if (r.status === "fulfilled") {
          const cls = buttons.length === 0 ? "btn" : "btn btn-secondary";
          buttons.push(`<a class="${cls}" href="${r.value.href}">Sign in with ${r.value.label}</a>`);
        } else {
          logger.error(
            { err: r.reason, provider: config.providers[i]?.id },
            "[oauth] upstream provider unreachable, omitted from sign-in page",
          );
        }
      });

      const available = buttons.length > 0;
      // Where the sign-in goes back to, so a person sent here by someone else
      // sees which client they would connect.
      const intro = available
        ? `Sign in to connect the AI client at <strong>${destination}</strong> to your account. You go back to ${destination} afterwards. If you did not start this from ${destination}, close this page.`
        : "Sign-in is temporarily unavailable. Please try again in a few minutes.";

      // Serve login page with one redirect button per provider.
      const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${GAME.name} MCP - Sign In</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #0f1117;
      color: #e4e4e7;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
    }
    .card {
      background: #1a1b23;
      border: 1px solid #2a2b35;
      border-radius: 12px;
      padding: 2.5rem;
      max-width: 400px;
      width: 100%;
      text-align: center;
    }
    h1 { font-size: 1.4rem; margin-bottom: 0.5rem; color: #f4f4f5; }
    p { font-size: 0.9rem; color: #a1a1aa; margin-bottom: 2rem; }
    p strong { color: #f4f4f5; }
    .btn {
      display: block;
      background: #6366f1;
      color: #fff;
      text-decoration: none;
      padding: 0.75rem 2rem;
      border-radius: 8px;
      font-size: 1rem;
      font-weight: 500;
      transition: background 0.15s;
    }
    .btn + .btn { margin-top: 0.75rem; }
    .btn:hover { background: #4f46e5; }
    .btn-secondary { background: transparent; border: 1px solid #2a2b35; color: #a1a1aa; }
    .btn-secondary:hover { background: #23242e; color: #e4e4e7; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${GAME.name} MCP</h1>
    <p>${intro}</p>
    ${buttons.join("\n    ")}
  </div>
</body>
</html>`;

      res.status(available ? 200 : 503).type("html").send(html);
    } catch (err) {
      logger.warn({ err }, "[oauth] authorize error");
      res.status(500).json({ error: "server_error" });
    }
  });

  // OIDC Callback (Keycloak redirects here after user authenticates)
  router.get("/mcp/oauth/oidc-callback", async (req: Request, res: Response) => {
    try {
      const { code, state, error, error_description } = req.query as Record<string, string>;

      if (error) {
        logger.warn({ error, error_description }, "[oauth] idp returned error");
        res.status(400).json({ error, error_description });
        return;
      }

      if (!code || !state) {
        res.status(400).json({ error: "invalid_request", error_description: "Missing code or state" });
        return;
      }

      // Look up the stored PKCE data
      const stored = pkceStore.get(state);
      if (!stored) {
        res.status(400).json({ error: "invalid_request", error_description: "Unknown or expired state" });
        return;
      }

      if (Date.now() > stored.expiresAt) {
        pkceStore.delete(state);
        res.status(400).json({ error: "invalid_request", error_description: "Authorization request expired" });
        return;
      }

      pkceStore.delete(state);

      // Which upstream did this leg start on?
      const provider = config.providers.find((p) => p.id === stored.providerId);
      if (!provider) {
        res.status(400).json({ error: "invalid_request", error_description: "Unknown provider" });
        return;
      }

      // Exchange the upstream code for tokens
      const tokens = await exchangeCode(
        provider.issuerUrl,
        provider.clientId,
        provider.clientSecret,
        code,
        config.publicUrl + "/mcp/oauth/oidc-callback",
        stored.verifier,
      );

      // Validate the ID token if present
      if (tokens.id_token) {
        const payload = await validateJwt(
          tokens.id_token,
          provider.issuerUrl,
          provider.clientId,
        );
        if (!payload) {
          logger.warn("[oauth] id token validation failed");
          res.status(401).json({ error: "invalid_token" });
          return;
        }
      }

      // Generate an MCP authorization code for the client
      const mcpCode = crypto.randomUUID();
      authCodes.set(mcpCode, {
        token: tokens.access_token,
        expiresIn: typeof tokens.expires_in === "number" && tokens.expires_in > 0 ? tokens.expires_in : 300,
        refreshToken: tokens.refresh_token,
        providerId: provider.id,
        redirectUri: stored.clientRedirectUri,
        codeChallenge: stored.codeChallenge,
        expiresAt: Date.now() + CODE_TTL,
      });

      logger.debug({ redirect: stored.clientRedirectUri }, "[oauth] oidc callback success");

      // Redirect back to the MCP client
      const redirectUrl = new URL(stored.clientRedirectUri);
      redirectUrl.searchParams.set("code", mcpCode);
      if (stored.clientState) {
        redirectUrl.searchParams.set("state", stored.clientState);
      }

      res.redirect(redirectUrl.toString());
    } catch (err) {
      logger.warn({ err }, "[oauth] oidc callback error");
      if (err instanceof OidcUnavailableError) {
        res.setHeader("Retry-After", AUTH_UNAVAILABLE.retryAfter);
        res.status(503).json({ error: "temporarily_unavailable", error_description: AUTH_UNAVAILABLE.body.error });
        return;
      }
      res.status(500).json({ error: "server_error" });
    }
  });

  // Token Endpoint
  router.post("/mcp/oauth/token", async (req: Request, res: Response) => {
    try {
      const ip = req.ip || req.socket.remoteAddress || "unknown";
      const body = (req.body ?? {}) as Record<string, string>;
      const { grant_type, code, code_verifier, redirect_uri } = body;

      if (grant_type === "refresh_token") {
        if (checkRateLimit(ip, "refresh")) {
          logger.warn({ ip, kind: "refresh" }, "[oauth] token endpoint rate limited");
          res.status(429).json({ error: "rate_limited" });
          return;
        }
        await handleRefresh(body.refresh_token, res);
        return;
      }

      // A code exchange comes from the AI vendor's servers, which many users
      // share an address with. A valid code is its own limit: it
      // was made by a sign-in in someone's browser (limited per address at
      // /authorize) and works once. Only a failed exchange counts against the
      // address, so one client's retries never lock out another user's sign-in.
      const refuse = (error: string, error_description?: string): void => {
        if (checkRateLimit(ip, "exchange")) {
          logger.warn({ ip, kind: "exchange" }, "[oauth] token endpoint rate limited");
          res.status(429).json({ error: "rate_limited" });
          return;
        }
        res.status(400).json(error_description ? { error, error_description } : { error });
      };

      if (grant_type !== "authorization_code") {
        refuse("unsupported_grant_type");
        return;
      }

      if (!code || !code_verifier) {
        refuse("invalid_request", "Missing code or code_verifier");
        return;
      }

      const stored = authCodes.get(code);
      if (!stored) {
        refuse("invalid_grant", "Unknown or expired authorization code");
        return;
      }

      if (Date.now() > stored.expiresAt) {
        authCodes.delete(code);
        refuse("invalid_grant", "Authorization code expired");
        return;
      }

      // Verify PKCE
      if (!verifyPkce(code_verifier, stored.codeChallenge)) {
        authCodes.delete(code);
        refuse("invalid_grant", "PKCE verification failed");
        return;
      }

      // redirect_uri angavs vid authorize → MÅSTE anges och matcha här (RFC 6749 §4.1.3).
      // (Tidigare kollades bara "om närvarande" → en klient kunde utelämna det.)
      if (stored.redirectUri && redirect_uri !== stored.redirectUri) {
        authCodes.delete(code);
        refuse("invalid_grant", "redirect_uri missing or mismatch");
        return;
      }

      // Authorization code is single-use
      authCodes.delete(code);

      logger.debug("[oauth] token exchange success");
      res.json(
        tokenResponse(stored.providerId, {
          access_token: stored.token,
          refresh_token: stored.refreshToken,
          expires_in: stored.expiresIn,
        }),
      );
    } catch (err) {
      logger.warn({ err }, "[oauth] token error");
      res.status(500).json({ error: "server_error" });
    }
  });

  // Refresh grant: the client sends back "<providerId>:<upstream refresh token>";
  // the upstream refresh needs our client secret, so the token alone is useless
  // to anyone else.
  async function handleRefresh(raw: string | undefined, res: Response): Promise<void> {
    const sep = raw?.indexOf(":") ?? -1;
    const provider = sep > 0 ? config.providers.find((p) => p.id === raw!.slice(0, sep)) : undefined;
    if (!raw || !provider) {
      res.status(400).json({ error: "invalid_grant", error_description: "Unknown refresh token" });
      return;
    }
    try {
      const tokens = await refreshTokens(provider.issuerUrl, provider.clientId, provider.clientSecret, raw.slice(sep + 1));
      res.json(tokenResponse(provider.id, tokens));
    } catch (err) {
      const failure = refreshFailure(err);
      logger.warn({ err, status: failure.status }, "[oauth] refresh failed");
      if (failure.status === 503) res.setHeader("Retry-After", "5");
      res.status(failure.status).json(failure.body);
    }
  }

  return router;
}

// The real upstream lifetime is passed on (claiming 24h made clients keep an
// expired token and hit 401s mid-conversation); the refresh token lets them
// renew silently.
function tokenResponse(providerId: string, tokens: Pick<TokenResponse, "access_token" | "refresh_token" | "expires_in">) {
  return {
    access_token: tokens.access_token,
    token_type: "Bearer",
    expires_in: typeof tokens.expires_in === "number" && tokens.expires_in > 0 ? tokens.expires_in : 300,
    ...(tokens.refresh_token ? { refresh_token: `${providerId}:${tokens.refresh_token}` } : {}),
  };
}
