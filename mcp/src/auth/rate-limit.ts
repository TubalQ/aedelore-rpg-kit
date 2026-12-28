interface RateLimitEntry {
  count: number;
  windowStart: number;
}

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_ATTEMPTS = 10;
const CLEANUP_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes

const limits = new Map<string, RateLimitEntry>();

// Refreshing a token is routine: a client does it every few minutes while a
// game runs, and every user of claude.ai reaches this server from the same few
// addresses. Counted with sign-ins (10 per 15 min and address), a table of
// four players could lock each other out. Refreshes get their own,
// roomier count per address.
const MAX_REFRESHES = 300;

/**
 * What a count is for. "signin": the sign-in page, opened in the user's own
 * browser. "refresh": token refreshes. "exchange": failed code exchanges,
 * which come from the AI vendor's shared servers; a valid code is
 * not counted, since it works only once.
 */
export type RateLimitKind = "signin" | "refresh" | "exchange";

const MAX_PER_KIND: Record<RateLimitKind, number> = {
  signin: MAX_ATTEMPTS,
  refresh: MAX_REFRESHES,
  exchange: MAX_ATTEMPTS,
};

/**
 * Returns true if the key (an IP address) is rate-limited (blocked).
 * Each `kind` has its own count per address.
 */
export function checkRateLimit(ip: string, kind: RateLimitKind = "signin"): boolean {
  const now = Date.now();
  const key = kind === "signin" ? ip : `${kind}:${ip}`;
  const max = MAX_PER_KIND[kind];
  const entry = limits.get(key);

  if (!entry || now - entry.windowStart > WINDOW_MS) {
    limits.set(key, { count: 1, windowStart: now });
    return false;
  }

  entry.count++;
  return entry.count > max;
}

export function cleanupRateLimits(): void {
  const now = Date.now();
  for (const [ip, entry] of limits) {
    if (now - entry.windowStart > WINDOW_MS) {
      limits.delete(ip);
    }
  }
}

// Auto-cleanup interval
const cleanupTimer = setInterval(cleanupRateLimits, CLEANUP_INTERVAL_MS);
cleanupTimer.unref();
