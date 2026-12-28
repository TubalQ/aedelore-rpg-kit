import { NextResponse } from "next/server";
import { anonymizeUser } from "@/lib/db/queries/users";
import { getSettings } from "@/lib/db/queries/app-settings";
import { hasKeycloakDeleteStep } from "@/lib/auth/keycloak-account";
import { ACCOUNT_DELETED_PATH, SIGN_IN_STEP_PATH, type AccountDeleteResponse } from "@/lib/auth/account-deleted";
import { requireSessionUser, withApi } from "@/lib/api/route-helpers";

/**
 * Deletes the caller's account (anonymizeUser) and says where the browser
 * goes next: /account-deleted, which offers Keycloak's own delete step for the
 * sign-in when the instance has it on and the account signed in through
 * Keycloak, and otherwise says the sign-in remains.
 */
export const POST = withApi(async (): Promise<NextResponse> => {
  // Only from the browser session: an MCP client's token must not be able to
  // delete the account.
  const user = await requireSessionUser();

  const { providers } = await anonymizeUser(user.id);

  const { keycloakDeleteAccount } = await getSettings();
  const signInStep = keycloakDeleteAccount && providers.includes("keycloak") && hasKeycloakDeleteStep();

  const body: AccountDeleteResponse = { ok: true, next: signInStep ? SIGN_IN_STEP_PATH : ACCOUNT_DELETED_PATH };
  return NextResponse.json(body);
});
