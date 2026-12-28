/** How a save travels, chosen by the autosave. */
export type SendOptions = {
  /** Lets the request outlive a page that is being closed or frozen. */
  keepalive?: boolean;
  /**
   * Gives up after this many ms with a TimeoutError, like a dropped connection:
   * a connection that hangs while the browser thinks it is online otherwise
   * leaves the request (and "Saving...") waiting without end.
   */
  timeoutMs?: number;
};

/**
 * Browsers refuse a keepalive request whose body is over 64 KiB (counted over
 * all keepalive requests in flight). A larger save is sent the usual way.
 */
export const KEEPALIVE_MAX_BYTES = 60_000;

type FetchOptions = Omit<RequestInit, "body" | "keepalive"> & SendOptions & {
  body?: unknown;
};

/**
 * The error text of an answer without a JSON body, such as a proxy's error
 * page: errorMessage shows its own text in the player's language for it.
 */
export const UNREADABLE_ERROR = "Request failed";

export class ApiError extends Error {
  constructor(
    public status: number,
    public data: { error: string; details?: unknown; code?: string; params?: Record<string, string | number> }
  ) {
    super(data.error);
    this.name = "ApiError";
  }
}

export async function api<T>(path: string, options: FetchOptions = {}): Promise<T> {
  const { body, headers: customHeaders, keepalive, timeoutMs, signal, ...rest } = options;
  const timeout = timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined;
  const abort = timeout && signal ? AbortSignal.any([signal, timeout]) : (timeout ?? signal);
  const json = body ? JSON.stringify(body) : undefined;
  const keep = keepalive === true && (json === undefined || new TextEncoder().encode(json).length <= KEEPALIVE_MAX_BYTES);

  const headers: HeadersInit = {
    "Content-Type": "application/json",
    ...customHeaders,
  };

  const response = await fetch(path, {
    ...rest,
    ...(keep ? { keepalive: true } : {}),
    ...(abort ? { signal: abort } : {}),
    headers,
    body: json,
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({ error: UNREADABLE_ERROR }));
    throw new ApiError(response.status, data);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json();
}
