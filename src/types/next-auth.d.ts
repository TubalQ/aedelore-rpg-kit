import "next-auth";
import "next-auth/jwt";

declare module "next-auth" {
  interface User {
    isAdmin?: boolean;
  }
  interface Session {
    user: {
      id: string;
      isAdmin: boolean;
      name?: string | null;
      email?: string | null;
      image?: string | null;
    };
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    isAdmin?: boolean;
    /**
     * The session's Keycloak refresh token: ends the SSO session at sign-out,
     * and asks Keycloak whether the session still lives.
     */
    keycloakRefreshToken?: string;
    /** When Keycloak was last asked about the session, ms since the epoch (session-check.ts). */
    kcCheckedAt?: number;
    /** Sign-in time, seconds since the epoch: the absolute lifetime counts from it. */
    authTime?: number;
    /** This session's own id, made at sign-in. */
    sid?: string;
    /** Fingerprint of the password the session was opened with (credentials only). */
    pw?: string;
  }
}
