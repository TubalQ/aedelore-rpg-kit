import type { TokenRef } from "./token-ref.js";

// Sized to the container (512 MB, heap about 259 MB) at about 1 MB per
// session; 500 could exhaust the heap before the cap was reached.
const MAX_SESSIONS = 150;
// Per user: clients that never send DELETE (or reconnect often) cannot hold
// more than this; the least recently used session of that user is closed.
const MAX_SESSIONS_PER_USER = 10;
// Idle expiry. A client whose session is gone gets 404 and re-initialises.
const SESSION_TTL = 2 * 60 * 60 * 1000; // 2 hours idle
// When the store is full, another user's session makes room for a newcomer
// only after this long without use; an active one is never closed.
const EVICTABLE_IDLE = 30 * 60 * 1000; // 30 minutes idle
const CLEANUP_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes

export interface SessionData {
  transport: unknown;
  server: unknown;
  token: TokenRef;
  userId: string;
  isAdmin: boolean;
  createdAt: number;
  lastSeenAt?: number;
}

function lastUse(session: SessionData): number {
  return session.lastSeenAt ?? session.createdAt;
}

export class McpSessionStore {
  private sessions = new Map<string, SessionData>();
  private cleanupTimer: ReturnType<typeof setInterval>;

  constructor() {
    this.cleanupTimer = setInterval(() => this.cleanup(), CLEANUP_INTERVAL_MS);
    this.cleanupTimer.unref();
  }

  // Stäng transport + MCP-server så SSE-strömmar och resurser inte läcker. Idempotent-tåligt:
  // sessionen tas bort ur mappen INNAN close() (som kan trigga transport.onclose→delete igen).
  private closeResources(session: SessionData): void {
    try {
      (session.transport as { close?: () => unknown } | null)?.close?.();
    } catch {
      /* ignore */
    }
    try {
      (session.server as { close?: () => unknown } | null)?.close?.();
    } catch {
      /* ignore */
    }
  }

  get(id: string): SessionData | undefined {
    const session = this.sessions.get(id);
    if (!session) return undefined;

    // Förnya TTL vid användning så en aktiv session inte dödas mitt i en konversation.
    if (Date.now() - lastUse(session) > SESSION_TTL) {
      this.delete(id);
      return undefined;
    }

    session.lastSeenAt = Date.now();
    return session;
  }

  /**
   * Stores a new session. At the cap per user, the user's own least recently
   * used session closes. When the store is full, the least recently used of
   * the closable sessions closes: the user's own, and other users' sessions
   * idle for EVICTABLE_IDLE. With none of those the new session is refused
   * (false) and the user's client is told to try again. It
   * used to close the least recently used session of anyone, so a few
   * accounts could push every other group out mid-game. Closing the user's own
   * session before the idle ones made two clients of one user close each
   * other's live sessions in turn.
   */
  set(id: string, data: SessionData): boolean {
    if (!this.sessions.has(id)) {
      this.cleanup();
      const own = [...this.sessions.entries()].filter(([, v]) => v.userId === data.userId);
      if (own.length >= MAX_SESSIONS_PER_USER) this.delete(this.leastRecentlyUsed(own));
      if (this.sessions.size >= MAX_SESSIONS) {
        const now = Date.now();
        const closable = [...this.sessions.entries()].filter(
          ([, v]) => v.userId === data.userId || now - lastUse(v) > EVICTABLE_IDLE,
        );
        if (closable.length === 0) return false;
        this.delete(this.leastRecentlyUsed(closable));
      }
    }
    this.sessions.set(id, data);
    return true;
  }

  private leastRecentlyUsed(entries: Array<[string, SessionData]>): string {
    return entries.reduce((a, b) => (lastUse(b[1]) < lastUse(a[1]) ? b : a))[0];
  }

  delete(id: string): boolean {
    const session = this.sessions.get(id);
    if (!session) return false;
    this.sessions.delete(id); // ta bort först → undvik re-entrancy via onclose
    this.closeResources(session);
    return true;
  }

  count(): number {
    return this.sessions.size;
  }

  cleanup(): void {
    const now = Date.now();
    for (const [id, session] of this.sessions) {
      if (now - lastUse(session) > SESSION_TTL) {
        this.delete(id);
      }
    }
  }

  destroy(): void {
    clearInterval(this.cleanupTimer);
    for (const id of [...this.sessions.keys()]) {
      this.delete(id);
    }
  }
}
