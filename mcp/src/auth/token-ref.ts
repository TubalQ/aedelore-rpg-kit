/**
 * The bearer token a live MCP session calls the app with.
 *
 * The tools of a session read it on every API call, so a client that renews
 * its access token keeps its session: the new token is offered here and the
 * next call uses it. Only a token that expires later replaces the current one.
 * Requests with the old and the new token can cross each other, and a late
 * request with the old token must not swap the session back to it.
 *
 * A session holds the tokens of one user only (auth/session-auth.ts), so the
 * user's id stays the same for the life of the ref.
 */
export class TokenRef {
  #token: string;
  #exp: number;
  /** The `sub` of the user whose tokens these are. */
  readonly userId: string;

  /** `exp` is the JWT exp claim, in seconds since the epoch. */
  constructor(token: string, exp: number, userId: string) {
    this.#token = token;
    this.#exp = exp;
    this.userId = userId;
  }

  get(): string {
    return this.#token;
  }

  get exp(): number {
    return this.#exp;
  }

  /** Takes `token` if it expires later than the current one. Returns whether it did. */
  offer(token: string, exp: number): boolean {
    if (exp <= this.#exp) return false;
    this.#token = token;
    this.#exp = exp;
    return true;
  }
}
