// The page an account deletion leads to, and what it says about the sign-in.
// Kept apart from keycloak-account.ts (node:crypto) so the settings page can
// import it in the browser.

/** The public page after an account deletion; Keycloak's delete step returns here. */
export const ACCOUNT_DELETED_PATH = "/account-deleted";

/** The same page when the sign-in is still to be removed in Keycloak: it says so and has the button. */
export const SIGN_IN_STEP_PATH = `${ACCOUNT_DELETED_PATH}?step=sign-in`;

/**
 * Whether the page offers Keycloak's delete step: right after the deletion,
 * and again to a person Keycloak sent back without the sign-in deleted.
 */
export function offersSignInStep(step: string | undefined, kcActionStatus: string | undefined): boolean {
  return signInDeletionStatus(kcActionStatus) !== "deleted" && (step === "sign-in" || kcActionStatus !== undefined);
}

/** How the sign-in deletion ended: deleted in Keycloak, cancelled there, or never done. */
export type SignInDeletion = "deleted" | "cancelled" | "kept";

/** The outcome from Keycloak's kc_action_status (success, cancelled, error) or its absence. */
export function signInDeletionStatus(kcActionStatus: string | undefined): SignInDeletion {
  if (kcActionStatus === "success") return "deleted";
  if (kcActionStatus === "cancelled") return "cancelled";
  return "kept";
}

/** The answer of POST /api/account/delete: where the browser goes next. */
export interface AccountDeleteResponse {
  ok: true;
  /** /account-deleted, with the step for the sign-in when there is one. */
  next: string;
}
