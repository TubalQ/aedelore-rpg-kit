import { getSettings } from "@/lib/db/queries/app-settings";
import { keycloakAccountUrl } from "@/lib/auth/keycloak-account";
import { SettingsView } from "./settings-view";

// The trash period is an instance setting (limits.trashDays), read here so the
// account deletion warning states the period that applies, and so is whether
// the deletion goes on to Keycloak's delete step. The account page's address
// comes from the configured issuer (none without Keycloak).
export default async function SettingsPage() {
  const { limits, keycloakDeleteAccount } = await getSettings();
  return (
    <SettingsView
      trashDays={limits.trashDays}
      keycloakStep={keycloakDeleteAccount && Boolean(process.env.AUTH_KEYCLOAK_ISSUER)}
      accountUrl={keycloakAccountUrl(process.env.AUTH_KEYCLOAK_ISSUER)}
    />
  );
}
