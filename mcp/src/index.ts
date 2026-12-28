import express from "express";
import crypto from "crypto";
import { config } from "./config.js";
import { logger } from "./logger.js";
import { gameDataAgeMs, loadGameData } from "./game-data/loader.js";
import { contractDrift } from "./game-data/contracts.js";
import { createOAuthRouter, MCP_PATHS, type OAuthConfig, type UpstreamProvider } from "./auth/oauth.js";
import { KNOWN_CALLBACKS } from "./auth/redirect-uris.js";
import { McpSessionStore, type SessionData } from "./auth/session-store.js";
import { authorizeSessionToken, sessionClaims, type SessionAuthResult, type ValidatedToken } from "./auth/session-auth.js";
import { TokenRef } from "./auth/token-ref.js";
import { AUTH_UNAVAILABLE, OidcUnavailableError, validateJwt } from "./auth/oidc.js";
import { createMcpServer, type ServerProfile } from "./server/mcp-factory.js";
import { healthBody } from "./server/health.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { GAME } from "./prompts/game.js";

const app = express();

// Behind one reverse proxy: trust one hop so req.ip is the client's (for rate
// limiting), not the proxy's; otherwise every client shares one rate-limit bucket.
app.set("trust proxy", 1);

// import_content payloads can be large; the default 100 kB would reject them
// before they reach MCP, which a client shows as a transport error.
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: false }));

// CORS: exact origin match. A prefix match could be bypassed
// (https://claude.ai.evil.com starts with https://claude.ai). localhost is allowed on any port.
const CORS_ORIGINS = new Set([
  "https://claude.ai",
  "https://chatgpt.com",
  "https://chat.openai.com",
  "https://chat.mistral.ai",
]);

function isAllowedOrigin(origin: string): boolean {
  try {
    const u = new URL(origin);
    if (u.hostname === "localhost" || u.hostname === "127.0.0.1") return true;
    return CORS_ORIGINS.has(u.origin);
  } catch {
    return false;
  }
}

app.use((_req, res, next) => {
  const origin = _req.headers.origin;
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, Mcp-Session-Id");
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id");
  if (_req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
});

// Load game data from the app API (once at boot, then refreshed in the
// background - see loader). Top-level await is fine here (module: NodeNext).
logger.info({ apiUrl: config.API_URL }, "Loading game data from app API");
await loadGameData();

// Session store
const sessionStore = new McpSessionStore();

// Upstream OIDC providers. There is one OIDC issuer (the KEYCLOAK_* env names are
// historical). The list shape allows another issuer to be added without
// touching the OAuth flow; the authorize page tolerates an unreachable provider.
const providers: UpstreamProvider[] = [
  {
    id: "keycloak",
    label: `${GAME.name} account`,
    issuerUrl: config.KEYCLOAK_ISSUER,
    clientId: config.KEYCLOAK_CLIENT_ID,
    clientSecret: config.KEYCLOAK_CLIENT_SECRET,
  },
];

// OAuth routes
const oauthConfig: OAuthConfig = {
  publicUrl: config.PUBLIC_URL,
  providers,
  allowedRedirectUris: config.ALLOWED_REDIRECT_HOSTS.uris,
};
// The setting's old form (a host per client) still works, read as the
// client's known callback URLs; the env should list the URLs themselves.
for (const host of config.ALLOWED_REDIRECT_HOSTS.legacyHosts) {
  logger.warn({ host, callbacks: KNOWN_CALLBACKS[host] }, "ALLOWED_REDIRECT_HOSTS names a host: read as its callback URLs; list the URLs instead");
}
app.use(createOAuthRouter(oauthConfig));

// Health check: 200 while the MCP can serve; the status says "drift" when the
// contract differs from the app's (server/health.ts).
app.get("/health", (_req, res) => {
  res.json(
    healthBody({
      sessions: sessionStore.count(),
      uptime: process.uptime(),
      gameDataAgeMs: gameDataAgeMs(),
      contractDrift: contractDrift(),
    }),
  );
});

// --- MCP endpoints ---

type McpPath = (typeof MCP_PATHS)[number];

// Which tool surface each endpoint serves (see server/mcp-factory.ts).
const PROFILE_BY_PATH: Record<McpPath, ServerProfile> = {
  "/mcp": "full",
  "/mcp/play": "play",
};

// RFC 9728 / MCP spec: clients (Claude/ChatGPT) discover the auth server through
// WWW-Authenticate on a 401 and can then start the OAuth flow by themselves. The
// metadata endpoint lives in the oauth router.
function setAuthChallenge(res: express.Response, path: McpPath = "/mcp"): void {
  res.setHeader(
    "WWW-Authenticate",
    `Bearer resource_metadata="${config.PUBLIC_URL}/.well-known/oauth-protected-resource${path === "/mcp" ? "" : path}"`,
  );
}

/**
 * The issuer's keys could not be fetched (validateJwt threw
 * OidcUnavailableError): a temporary 503 without a challenge, never a 401, so
 * a valid token is not sent through a new sign-in.
 */
function sendAuthUnavailable(res: express.Response): void {
  res.setHeader("Retry-After", AUTH_UNAVAILABLE.retryAfter);
  res.status(AUTH_UNAVAILABLE.status).json(AUTH_UNAVAILABLE.body);
}

/**
 * A valid token, null for a missing or invalid one. Throws
 * OidcUnavailableError when the token could not be checked.
 */
async function validateToken(authHeader: string | undefined): Promise<ValidatedToken | null> {
  if (!authHeader?.startsWith("Bearer ")) {
    logger.warn("Missing or malformed Authorization header");
    return null;
  }
  const token = authHeader.slice(7);
  logger.debug({ tokenLength: token.length }, "Validating token");

  // Try each configured upstream (currently only Keycloak), each with its own
  // client id for the aud/azp binding.
  for (const p of providers) {
    const payload = await validateJwt(token, p.issuerUrl, p.clientId);
    if (payload) {
      const claims = sessionClaims(payload);
      if (!claims) {
        logger.warn({ provider: p.id }, "Token without sub or exp refused");
        return null;
      }
      logger.info({ sub: claims.userId, provider: p.id }, "Token validated successfully");
      return { token, userId: claims.userId, exp: claims.exp, isAdmin: false };
    }
  }

  logger.warn("JWT validation returned null for all providers");
  return null;
}

/**
 * Checks the bearer token of a request on an existing session (see
 * auth/session-auth.ts). A renewed token of the same user is taken over by the
 * session; it used to close the session with 404, so the client had to
 * initialise again and the session forgot what it had already sent. A
 * different user's token is a 401.
 */
async function authorizeSessionRequest(
  req: express.Request,
  res: express.Response,
  sessionId: string,
  existing: SessionData,
  path: McpPath,
): Promise<boolean> {
  let result: SessionAuthResult;
  try {
    result = await authorizeSessionToken(existing, req.headers.authorization, validateToken);
  } catch (err) {
    if (!(err instanceof OidcUnavailableError)) throw err;
    sendAuthUnavailable(res);
    return false;
  }
  if (result.ok) {
    if (result.swapped) logger.info({ sessionId, userId: existing.userId }, "mcp_session_token_swapped");
    return true;
  }
  setAuthChallenge(res, path);
  res.status(401).json({ error: result.error });
  return false;
}

for (const path of MCP_PATHS) {
  // POST /mcp - handle JSON-RPC requests
  app.post(path, async (req, res) => {
    const sessionId = req.headers["mcp-session-id"] as string | undefined;

    if (sessionId) {
      const existing = sessionStore.get(sessionId);
      if (!existing) {
        res.status(404).json({ error: "Session not found or expired" });
        return;
      }

      if (!(await authorizeSessionRequest(req, res, sessionId, existing, path))) return;

      const transport = existing.transport as StreamableHTTPServerTransport;
      await transport.handleRequest(req, res, req.body);
      return;
    }

    let authResult: ValidatedToken | null;
    try {
      authResult = await validateToken(req.headers.authorization);
    } catch (err) {
      if (!(err instanceof OidcUnavailableError)) throw err;
      sendAuthUnavailable(res);
      return;
    }
    if (!authResult) {
      setAuthChallenge(res, path);
      res.status(401).json({ error: "Invalid or missing bearer token" });
      return;
    }

    // Authenticated first, so OAuth discovery still gets its 401. Then only
    // an initialize request starts a session. Any other POST
    // without a session id used to create a session that counted against the
    // cap until it expired.
    if (!isInitializeRequest(req.body)) {
      res.status(400).json({
        jsonrpc: "2.0",
        error: { code: -32000, message: "Bad Request: no valid session id; send initialize first" },
        id: null,
      });
      return;
    }
    const newSessionId = crypto.randomUUID();

    const token = new TokenRef(authResult.token, authResult.exp, authResult.userId);
    const server = createMcpServer({
      apiUrl: config.API_URL,
      token,
      userId: authResult.userId,
      isAdmin: authResult.isAdmin,
      profile: PROFILE_BY_PATH[path],
    });

    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => newSessionId,
      onsessioninitialized: () => {},
    });
    // Client disconnect: drop the session at once (otherwise it lingers until the 24h sweep).
    transport.onclose = () => {
      sessionStore.delete(newSessionId);
    };

    const stored = sessionStore.set(newSessionId, {
      transport,
      server,
      token,
      userId: authResult.userId,
      isAdmin: authResult.isAdmin,
      createdAt: Date.now(),
    });

    if (!stored) {
      // Full with other users' active sessions, none of them this user's
      // (auth/session-store.ts): refused instead of closing someone's game.
      logger.warn({ userId: authResult.userId, sessions: sessionStore.count() }, "mcp_session_refused_store_full");
      res.setHeader("Retry-After", "60");
      res.status(503).json({ error: "Server busy, try again shortly" });
      return;
    }

    await server.connect(transport);

    logger.info({ sessionId: newSessionId, userId: authResult.userId, profile: PROFILE_BY_PATH[path] }, "mcp_session_created");

    await transport.handleRequest(req, res, req.body);
  });

  // GET /mcp - SSE stream for server-to-client notifications
  app.get(path, async (req, res) => {
    const sessionId = req.headers["mcp-session-id"] as string | undefined;
    if (!sessionId) {
      res.status(400).json({ error: "Mcp-Session-Id header required" });
      return;
    }

    const existing = sessionStore.get(sessionId);
    if (!existing) {
      res.status(404).json({ error: "Session not found" });
      return;
    }

    // The same token check as POST: otherwise anyone with a session UUID could read the stream.
    if (!(await authorizeSessionRequest(req, res, sessionId, existing, path))) return;

    const transport = existing.transport as StreamableHTTPServerTransport;
    await transport.handleRequest(req, res);
  });

  // DELETE /mcp - close session
  app.delete(path, async (req, res) => {
    const sessionId = req.headers["mcp-session-id"] as string | undefined;
    if (!sessionId) {
      res.status(400).json({ error: "Mcp-Session-Id header required" });
      return;
    }

    const existing = sessionStore.get(sessionId);
    if (!existing) {
      res.status(204).end();
      return;
    }
    // Require a valid, matching token: otherwise anyone with the UUID could close the session (DoS).
    if (!(await authorizeSessionRequest(req, res, sessionId, existing, path))) return;

    sessionStore.delete(sessionId);
    logger.info({ sessionId }, "mcp_session_closed");
    res.status(204).end();
  });
}

// Start server
const httpServer = app.listen(config.PORT, "0.0.0.0", () => {
  logger.info({ port: config.PORT, publicUrl: config.PUBLIC_URL }, "MCP server started");
});

// Graceful shutdown: close active sessions (transports/SSE) and the HTTP server before exit.
process.on("SIGTERM", () => {
  logger.info("Shutting down");
  sessionStore.destroy();
  httpServer.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
});

process.on("uncaughtException", (err) => {
  logger.error({ err }, "Uncaught exception");
  process.exit(1);
});

process.on("unhandledRejection", (reason) => {
  logger.error({ reason }, "Unhandled rejection");
});
