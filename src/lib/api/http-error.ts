import { apiErrorBody, type ApiErrorCode, type ApiErrorParams } from "@/lib/api/error-codes";

/**
 * An error with an HTTP status, turned into `{ error, details? }` by withApi
 * (route-helpers.ts). Its own module so the query layer can throw it without
 * importing the route helpers (and with them next-auth).
 */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/**
 * An HttpError the page can show in the player's language (error-codes.ts).
 * `details` goes along as it does for an HttpError, for the MCP and the AI.
 */
export class CodedHttpError extends HttpError {
  constructor(
    status: number,
    public readonly code: ApiErrorCode,
    public readonly params?: ApiErrorParams,
    details?: unknown,
  ) {
    super(status, apiErrorBody(code, params).error, details);
    this.name = "CodedHttpError";
  }
}

/**
 * A 503 CodedHttpError answered with Retry-After: something the request needs
 * did not answer, and the client should try again in that many seconds.
 */
export class RetryLaterError extends CodedHttpError {
  constructor(
    code: ApiErrorCode,
    public readonly retryAfterSeconds: number,
    params?: ApiErrorParams,
  ) {
    super(503, code, params);
    this.name = "RetryLaterError";
  }
}
