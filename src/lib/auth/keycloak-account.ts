import { createHash, randomBytes } from "node:crypto";
import { ACCOUNT_DELETED_PATH } from "@/lib/auth/account-deleted";
import type { Locale } from "@/lib/schemas/preferences";

// Links into the sign-in service (Keycloak) for what the app leaves to it:
// the account console (password, e-mail, signing out everywhere, two-step
// sign-in) and its own step for deleting the sign-in. Both are built from the
// configured issuer (AUTH_KEYCLOAK_ISSUER), so no host is written in the code.

/** The issuer as a URL without a trailing slash, or null when it is unset or no http(s) URL. */
function issuerBase(issuer: string | undefined): string | null {
  if (!issuer) return null;
  try {
    const url = new URL(issuer);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.href.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/** Keycloak's account console for the realm (`<issuer>/account`), or null without an issuer. */
export function keycloakAccountUrl(issuer: string | undefined): string | null {
  const base = issuerBase(issuer);
  return base ? `${base}/account` : null;
}

export interface KeycloakDeleteConfig {
  issuer: string | undefined;
  clientId: string | undefined;
  /** The app's public origin (AUTH_URL); Keycloak sends the user back to its /account-deleted. */
  appUrl: string | undefined;
  /** The reader's language, for a realm that has it. */
  locale?: Locale;
}

/** Whether the configuration has every part of the delete step. */
export function hasKeycloakDeleteStep(): boolean {
  return keycloakDeleteAccountUrl(deleteStepConfig()) !== null;
}

/** The delete step's configuration, from the environment. */
export function deleteStepConfig(): KeycloakDeleteConfig {
  return { issuer: process.env.AUTH_KEYCLOAK_ISSUER, clientId: process.env.AUTH_KEYCLOAK_ID, appUrl: process.env.AUTH_URL };
}

/**
 * Keycloak's own step for deleting the sign-in (the application-initiated
 * action delete_account), or null when the configuration lacks a part.
 * Keycloak asks the person to sign in again, deletes the login and shows its
 * own receipt; a cancel, or a realm where the action is not enabled, sends
 * them back to /account-deleted with kc_action_status. The client requires
 * PKCE, so a challenge is sent; the code that comes back is never exchanged.
 */
export function keycloakDeleteAccountUrl({ issuer, clientId, appUrl, locale }: KeycloakDeleteConfig): string | null {
  const base = issuerBase(issuer);
  if (!base || !clientId || !appUrl) return null;
  let returnTo: string;
  try {
    returnTo = new URL(ACCOUNT_DELETED_PATH, appUrl).href;
  } catch {
    return null;
  }
  const verifier = randomBytes(32).toString("base64url");
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    scope: "openid",
    redirect_uri: returnTo,
    kc_action: "delete_account",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    state: randomBytes(16).toString("base64url"),
  });
  if (locale) params.set("ui_locales", locale);
  return `${base}/protocol/openid-connect/auth?${params}`;
}
