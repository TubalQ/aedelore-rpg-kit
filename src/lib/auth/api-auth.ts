import { auth } from "@/lib/auth/config";
import { bearerAuth, type BearerSession } from "@/lib/auth/bearer";
import type { Session } from "next-auth";

/** The signed-in browser session (cookie), or null. An MCP bearer token does not count. */
export async function sessionAuth(): Promise<Session | null> {
  const session = await auth();
  if (session && typeof session === "object" && "user" in session && session.user?.id) {
    return session as Session;
  }
  return null;
}

/**
 * The browser session, or the user an MCP bearer token stands for (never
 * admin). A valid token without an app account throws the coded 403
 * accountNotLinked (bearerAuth), which withApi turns into the answer.
 */
export async function apiAuth(): Promise<Session | BearerSession | null> {
  return (await sessionAuth()) ?? bearerAuth();
}
