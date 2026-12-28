import type { TokenRef } from "../auth/token-ref.js";
import { logger } from "../logger.js";

const RETRY_BASE_MS = 200;
const RETRY_MULTIPLIER = 4;
// Keep the whole budget (timeout x attempts + backoff) under the tool timeout of
// typical MCP clients; otherwise the client gives up while the server still tries.
const DEFAULT_RETRIES = 2;
const DEFAULT_TIMEOUT_MS = 10_000;
// App errors can be whole HTML pages; the tool error must stay readable for the model.
const MAX_ERROR_BODY = 500;

/**
 * What the app answered when it refused a call: the HTTP status and, when the
 * body is the app's JSON error ({ error, code, params?, details? }), those
 * fields, read from the whole body before the message cuts it. The message
 * stays "API <status>: <body, cut>", so code that reads it keeps working.
 */
export class ApiError extends Error {
  readonly status: number;
  /** The app's error code (src/lib/api/error-codes.ts), when it sent one. */
  readonly code?: string;
  /** The app's English text, its params already filled in. */
  readonly error?: string;
  readonly params?: Record<string, unknown>;
  readonly details?: unknown;

  constructor(status: number, raw: string) {
    super(`API ${status}: ${raw.length > MAX_ERROR_BODY ? `${raw.slice(0, MAX_ERROR_BODY)}…` : raw}`);
    this.status = status;
    const body = parseErrorBody(raw);
    if (body) {
      this.code = body.code;
      this.error = body.error;
      this.params = body.params;
      this.details = body.details;
    }
  }
}

function parseErrorBody(raw: string): { code?: string; error?: string; params?: Record<string, unknown>; details?: unknown } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const o = parsed as Record<string, unknown>;
  const params = o.params && typeof o.params === "object" && !Array.isArray(o.params) ? (o.params as Record<string, unknown>) : undefined;
  return {
    code: typeof o.code === "string" ? o.code : undefined,
    error: typeof o.error === "string" ? o.error : undefined,
    params,
    details: o.details,
  };
}

export interface ApiClientOptions {
  /** The wait before the first retry; each later one waits RETRY_MULTIPLIER times longer. */
  retryBaseMs?: number;
}

export class ApiClient {
  private readonly retryBaseMs: number;

  constructor(
    private baseUrl: string,
    options: ApiClientOptions = {},
  ) {
    this.retryBaseMs = options.retryBaseMs ?? RETRY_BASE_MS;
  }

  async request<T>(
    path: string,
    /** null for the public endpoints (wiki), which take no bearer. */
    token: TokenRef | null,
    options?: {
      method?: string;
      body?: unknown;
      retries?: number;
      timeout?: number;
    },
  ): Promise<T> {
    const method = options?.method ?? "GET";
    const maxRetries = options?.retries ?? DEFAULT_RETRIES;
    const timeout = options?.timeout ?? DEFAULT_TIMEOUT_MS;
    // Retry only idempotent calls. A timeout/5xx AFTER the server committed a POST/PUT
    // would otherwise write twice (a double create_campaign, give_xp, import_content ...).
    const idempotent = method === "GET";

    const body = options?.body === undefined ? undefined : JSON.stringify(options.body);

    let lastError: unknown;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (attempt > 0) {
        const delayMs = this.retryBaseMs * Math.pow(RETRY_MULTIPLIER, attempt - 1);
        logger.debug({ attempt, delayMs, path }, "Retrying API request");
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);

      try {
        // Read per attempt: a renewed token applies to the next try.
        const response = await fetch(`${this.baseUrl}${path}`, {
          method,
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token.get()}` } : {}),
          },
          body,
          signal: controller.signal,
        });

        clearTimeout(timer);

        if (response.status === 204) {
          return null as T;
        }

        if (!response.ok) {
          const failed = new ApiError(response.status, await response.text());
          if (response.status >= 500 && attempt < maxRetries && idempotent) {
            lastError = failed;
            continue;
          }
          throw failed;
        }

        return (await response.json()) as T;
      } catch (error: unknown) {
        clearTimeout(timer);

        if (error instanceof Error && error.message.startsWith("API 4")) {
          throw error;
        }

        lastError = error;

        if (attempt < maxRetries && idempotent) {
          continue;
        }

        // A write that timed out may still have been saved. The bare
        // "This operation was aborted" invited the model to run it again:
        // double XP, a second copy of an item.
        if (!idempotent && error instanceof Error && error.name === "AbortError") {
          throw new Error(
            `No answer within ${Math.round(timeout / 1000)} s. The change may or may not have been saved. Do not repeat it blindly: read the current state first and redo it only if it is missing.`,
          );
        }

        throw lastError;
      }
    }

    throw lastError;
  }
}
