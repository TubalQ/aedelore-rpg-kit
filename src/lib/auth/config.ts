import { randomUUID } from "node:crypto";
import NextAuth, { type NextAuthConfig } from "next-auth";
import type { Adapter } from "next-auth/adapters";
import Keycloak from "next-auth/providers/keycloak";
import Credentials from "next-auth/providers/credentials";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { headers } from "next/headers";
import { after } from "next/server";
import { db } from "@/lib/db/client";
import { users, accounts, authSessions, verificationTokens } from "@/lib/db/schema";
import {
  logLogin,
  getUserById,
  getUserByEmail,
} from "@/lib/db/queries/users";
import { purgeTrashHourly } from "@/lib/db/queries/trash-purge";
import { endKeycloakSession } from "@/lib/auth/keycloak-logout";
import { checkKeycloakSession, forgetSession, latestRefreshToken, outlivedSignIn } from "@/lib/auth/session-check";
import { authorizeCredentials, passwordAuthEnabled, passwordFingerprint } from "@/lib/auth/credentials";
import { findUserByEmailInsensitive, updatePasswordHash } from "@/lib/db/queries/local-accounts";

/**
 * Runs work after the response is sent (after()), so the request does not
 * wait for it. Outside a request scope, where after() throws, it starts right
 * away without being awaited. The work catches and logs its own errors.
 */
function afterResponse(work: () => Promise<void>): void {
  try {
    after(work);
  } catch {
    void work();
  }
}

/** Client IP and user agent for the login audit trail; null when unavailable. */
async function requestContext(): Promise<{ ip: string | null; ua: string | null }> {
  try {
    const h = await headers();
    const forwarded = h.get("x-forwarded-for");
    const ip = forwarded?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
    return { ip, ua: h.get("user-agent") };
  } catch {
    // headers() throws outside a request scope - never break sign-in over it.
    return { ip: null, ua: null };
  }
}

// ─── Adapter ─────────────────────────────────────────────
//
// The stock Drizzle adapter is wrapped to enforce one rule: an OIDC sign-in may
// be linked to an existing account by email ONLY when that account has no
// password.
//
// Why the rule is needed. Registration is open to the public, and a
// self-registered address is unverified - nobody proves they own it. If OIDC
// identities were linked to any address match, an attacker could register
// locally as someone@example.com, wait for the real owner to sign in through
// an email-linking OIDC provider, and end up holding a password on the victim's account. That is the
// well-known hazard NextAuth names in `allowDangerousEmailAccountLinking`.
//
// Why the rule lives here and not in the signIn callback. NextAuth resolves the
// account-linking question inside the adapter, before any callback runs; by the
// time signIn() is reached the link has already been made or already thrown.
// Hiding unsafe candidates from getUserByEmail is therefore the only place the
// policy can actually take effect.
//
// Keycloak itself never email-links (no allowDangerousEmailAccountLinking), so
// in practice this guard only matters if a linking provider is added again.
const baseAdapter = DrizzleAdapter(db, {
  usersTable: users,
  accountsTable: accounts,
  sessionsTable: authSessions,
  verificationTokensTable: verificationTokens,
});

/** Thrown when an OIDC identity collides with an existing password account. */
export const EMAIL_CLAIMED_BY_PASSWORD_ACCOUNT = "EmailClaimedByPasswordAccount";

const adapter: Adapter = {
  ...baseAdapter,

  async getUserByEmail(email) {
    const candidate = await baseAdapter.getUserByEmail!(email);
    if (!candidate) return null;

    const full = await getUserByEmail(email);
    if (full?.passwordHash) {
      // Withhold the account: linking it here would be the takeover above.
      // The user is told to sign in with their password and link SSO from
      // settings, which is a decision made from an authenticated session.
      return null;
    }
    return candidate;
  },

  async createUser(data) {
    // getUserByEmail withheld the colliding account, so NextAuth's next move is
    // to create a fresh user with the same address. Stop that here: it would
    // otherwise surface as a raw unique-constraint error.
    if (data.email) {
      const existing = await getUserByEmail(data.email);
      if (existing) throw new Error(EMAIL_CLAIMED_BY_PASSWORD_ACCOUNT);
    }
    return baseAdapter.createUser!(data);
  },
};

// ─── Providers ───────────────────────────────────────────
//
// One OIDC provider (any OIDC issuer; the env names say Keycloak), where
// registration happens. No email-linking: a fresh identity always creates a
// fresh user, and a colliding email surfaces OAuthAccountNotLinked rather than
// silently merging two unverified identities.
//
// An account linked to a provider that is no longer configured is moved to the
// current one by mapping its `accounts` row to the current provider's subject.
const providers: NextAuthConfig["providers"] = [];

// The OIDC provider, configured through the AUTH_KEYCLOAK_* env names.
if (process.env.AUTH_KEYCLOAK_ISSUER) {
  providers.push(
    Keycloak({
      id: "keycloak",
      name: "Keycloak",
      clientId: process.env.AUTH_KEYCLOAK_ID,
      clientSecret: process.env.AUTH_KEYCLOAK_SECRET || "",
      issuer: process.env.AUTH_KEYCLOAK_ISSUER,
      // Send state (CSRF) alongside PKCE, so the authorization request is
      // well-formed and correlated on the callback.
      checks: ["pkce", "state"],
    }),
  );
}

// Email/password, only where the operator turns it on (the self-hosted kit,
// AUTH_PASSWORD_ENABLED=true). A deployment can run OIDC only.
if (passwordAuthEnabled()) {
  providers.push(
    Credentials({
      id: "credentials",
      credentials: { email: {}, password: {} },
      async authorize(creds) {
        const { ip, ua } = await requestContext();
        return authorizeCredentials(creds?.email, creds?.password, {
          findUser: findUserByEmailInsensitive,
          saveHash: updatePasswordHash,
          log: (userId, success, method) => logLogin(userId, ip, ua, success, method),
        });
      },
    }),
  );
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter,
  providers,
  session: {
    strategy: "jwt",
    maxAge: 24 * 60 * 60,
  },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  callbacks: {
    async signIn({ user, account }) {
      // An existing linked account arrives with its DB id; a brand-new identity
      // arrives with only the provider's subject (no matching DB row). signIn
      // runs before the adapter creates the user, so this decides whether a new
      // account may be created at all (returning false leaves no orphan row).
      const existing = user.id ? await getUserById(user.id) : null;

      if (existing) {
        // Known account: allow unless it was deactivated / soft-deleted.
        return existing.deletedAt === null;
      }

      // Brand-new identity: Keycloak may create new users freely.
      return account?.provider === "keycloak";
    },
    async jwt({ token, user, account }) {
      if (user) {
        token.id = user.id;
        // A sign-in: when it happened (the absolute lifetime counts from it)
        // and a name for this session (session-check.ts).
        token.authTime = Math.floor(Date.now() / 1000);
        token.sid = randomUUID();
      }
      // Kept (encrypted, server-only cookie) so sign-out can end the Keycloak
      // session too, and so the session can ask Keycloak whether it
      // still lives. Never copied into the client-visible session.
      if (account?.provider === "keycloak" && account.refresh_token) {
        token.keycloakRefreshToken = account.refresh_token;
        token.kcCheckedAt = Date.now();
      }
      if (!token.id) return token;
      // Read the account on every request: a deleted/deactivated user loses the
      // session at once (a stateless JWT would otherwise live for 24h), and a
      // revoked admin loses admin rights at once instead of at the next sign-in.
      const dbUser = await getUserById(token.id as string);
      if (!dbUser || dbUser.deletedAt !== null) return null;
      // A password session remembers which password it was opened with; a
      // changed or reset password ends it here.
      if (account?.provider === "credentials" && dbUser.passwordHash) {
        token.pw = passwordFingerprint(dbUser.passwordHash);
      } else if (typeof token.pw === "string" && (!dbUser.passwordHash || passwordFingerprint(dbUser.passwordHash) !== token.pw)) {
        return null;
      }
      token.isAdmin = dbUser.isAdmin ?? false;
      // 30 days after sign-in, once Keycloak has ended the session (the user
      // disabled or deleted, signed out everywhere), and once its refresh
      // token has expired, the session ends (session-check.ts). Keycloak
      // is asked at most every 5 minutes.
      if (outlivedSignIn(token)) return null;
      if ((await checkKeycloakSession(token)) === "ended") return null;
      return token;
    },
    session({ session, token }) {
      if (session.user && token.id) {
        session.user.id = token.id as string;
        session.user.isAdmin = token.isAdmin as boolean;
      }
      return session;
    },
  },
  events: {
    async signOut(message) {
      // JWT strategy: the decoded token arrives here (the cookie is cleared
      // afterwards regardless of the outcome).
      const token = "token" in message ? message.token : null;
      // The newest refresh token: the cookie's may be older than the one the
      // session check last got (session-check.ts).
      const refreshToken = latestRefreshToken(token);
      forgetSession(token);
      await endKeycloakSession(refreshToken, {
        issuer: process.env.AUTH_KEYCLOAK_ISSUER,
        clientId: process.env.AUTH_KEYCLOAK_ID,
        clientSecret: process.env.AUTH_KEYCLOAK_SECRET,
      });
    },
    async signIn({ user, account }) {
      if (user.id) {
        const { ip, ua } = await requestContext();
        await logLogin(user.id, ip, ua, true, account?.provider ?? "oidc");
      }
      // The trash is emptied after its period, at most once an hour, after
      // the response: a purge (up to hundreds of deletes) never holds up a login.
      afterResponse(purgeTrashHourly);
    },
  },
});
