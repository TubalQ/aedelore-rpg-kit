import { z } from "zod";
import type { TokenRef } from "./token-ref.js";

/** A bearer token that passed signature, issuer and client checks. */
export interface ValidatedToken {
  token: string;
  userId: string;
  /** JWT exp claim, seconds since the epoch. */
  exp: number;
  isAdmin: boolean;
}

// A session follows its user's renewed tokens, so the user must be
// known: without sub, every such token would count as the same user. Without
// exp a token would never be replaced by a renewed one, and never expire.
const SessionClaimsSchema = z.object({
  sub: z.string().min(1),
  exp: z.number(),
});

/** The claims a session is bound to, or null when sub or exp is missing. */
export function sessionClaims(payload: unknown): { userId: string; exp: number } | null {
  const parsed = SessionClaimsSchema.safeParse(payload);
  if (!parsed.success) return null;
  return { userId: parsed.data.sub, exp: parsed.data.exp };
}

export type SessionAuthResult =
  | { ok: true; swapped: boolean }
  | { ok: false; error: string };

/**
 * Checks the bearer token of a request on an existing MCP session.
 *
 * A valid token of the session's user is let through. When it expires later
 * than the one the session holds, the session takes it (the client renewed its
 * token), so the session and what it remembers survive the renewal. An older
 * token of the same user is still let through but never swaps back. A token
 * of another user, or an invalid one, is refused. When the token cannot be
 * checked at all (the issuer's keys are unavailable), validate's
 * OidcUnavailableError is passed on for the caller to answer 503.
 */
export async function authorizeSessionToken(
  session: { token: TokenRef; userId: string },
  authHeader: string | undefined,
  validate: (authHeader: string | undefined) => Promise<ValidatedToken | null>,
): Promise<SessionAuthResult> {
  const auth = await validate(authHeader);
  if (!auth) return { ok: false, error: "Invalid or missing bearer token" };
  if (auth.userId !== session.userId) return { ok: false, error: "Token belongs to another user" };
  return { ok: true, swapped: session.token.offer(auth.token, auth.exp) };
}
