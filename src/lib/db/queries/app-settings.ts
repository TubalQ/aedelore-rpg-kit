import { db } from "@/lib/db/client";
import { appSettings } from "@/lib/db/schema";
import { eq, sql } from "drizzle-orm";
import { cache } from "react";
import { loggableError } from "@/lib/db/loggable-error";

// App-wide, admin-editable instance settings (SSoT = DB). Secrets stay in env;
// these are non-secret operational toggles. Registration and account policy
// live in the OIDC provider, not here.
export interface AppSettings {
  /** Umami website id for /stats.js, or null to disable analytics. */
  analyticsId: string | null;
  /**
   * Limits on stored data: they stop abuse and
   * are far above normal play. Changed here without a build. The counts of
   * characters, campaigns and sessions include the trash,
   * and the trash is emptied after trashDays. accountMb caps the bytes an
   * account stores. The row cap (4 MB per character, session and stash
   * entry) is a CHECK in the database.
   */
  limits: DataLimits;
  /**
   * The address people write to about the service: security.txt's Contact and
   * the privacy page's contact section. null leaves both without one, and
   * /.well-known/security.txt answers 404.
   */
  contactEmail: string | null;
  /**
   * Whether deleting an account goes on to the sign-in service's own delete
   * step (Keycloak's delete_account action, lib/auth/keycloak-account.ts). On
   * only once the realm has the action enabled, the delete-account role in its
   * default roles and the app's /account-deleted among the client's redirect
   * URIs; off, the account page says the sign-in remains.
   */
  keycloakDeleteAccount: boolean;
}

export interface DataLimits {
  /** Largest top-level field of a character's, session's or stash entry's data, in kB. */
  fieldKb: number;
  charactersPerUser: number;
  campaignsPerUser: number;
  sessionsPerCampaign: number;
  stashPerCampaign: number;
  /** Days a character, campaign or session stays in the trash before it is deleted for good (trash-purge.ts). */
  trashDays: number;
  /** The most data an account may store, the trash included, in MB (lib/api/data-budget.ts). */
  accountMb: number;
  /** Players who may join one campaign with its code; the DM is not counted (joinCampaign). */
  playersPerCampaign: number;
}

export const DEFAULT_LIMITS: DataLimits = {
  fieldKb: 256,
  charactersPerUser: 50,
  campaignsPerUser: 20,
  sessionsPerCampaign: 500,
  stashPerCampaign: 1000,
  trashDays: 30,
  accountMb: 25,
  playersPerCampaign: 12,
};

// Fresh-install default: no analytics. An admin turns them on in /settings-admin.
const DEFAULTS: AppSettings = {
  analyticsId: null,
  limits: DEFAULT_LIMITS,
  contactEmail: null,
  keycloakDeleteAccount: false,
};

type Conn = typeof db | Parameters<Parameters<(typeof db)["transaction"]>[0]>[0];

/**
 * The settings as stored (the row merged over defaults). A read that fails
 * throws: for a path that deletes data by them (purgeTrash), where the
 * defaults would be a guess. Inside a transaction, pass it as `conn`: the
 * read then takes no second pool connection, and a failed read, which aborts
 * the transaction, is an error and never a silent rollback.
 */
export async function getSettingsStrict(conn: Conn = db): Promise<AppSettings> {
  const [row] = await conn
    .select()
    .from(appSettings)
    .where(eq(appSettings.id, 1))
    .limit(1);
  const stored = (row?.data as Partial<AppSettings>) ?? {};
  // Only the keys AppSettings has: a row can carry keys an older version
  // stored (registrationOpen, credentialsEnabled), and handing them back would
  // make every save of the admin page a 400.
  // limits merged per key, so a row with only some of them keeps the rest.
  return {
    analyticsId: stored.analyticsId ?? DEFAULTS.analyticsId,
    limits: { ...DEFAULT_LIMITS, ...(stored.limits ?? {}) },
    contactEmail: stored.contactEmail ?? DEFAULTS.contactEmail,
    keycloakDeleteAccount: stored.keycloakDeleteAccount ?? DEFAULTS.keycloakDeleteAccount,
  };
}

/**
 * Current settings (DB row merged over defaults). Request-memoized. A read
 * that fails is logged and gives the defaults, so auth and the layout never
 * crash on it; nothing that deletes data may rely on this (getSettingsStrict).
 */
export const getSettings = cache(async (): Promise<AppSettings> => {
  try {
    return await getSettingsStrict();
  } catch (err) {
    console.error("[app-settings] could not read the settings, using the defaults", loggableError(err));
    return DEFAULTS;
  }
});

/**
 * Upsert a partial settings patch into the singleton row, in one statement
 * (rule 11): two saves at once keep each other's keys, and two first saves
 * do not collide on the row's id.
 */
export async function setSettings(patch: Partial<AppSettings>): Promise<void> {
  const next: AppSettings = { ...DEFAULTS, ...patch };
  await db
    .insert(appSettings)
    .values({ id: 1, data: next })
    .onConflictDoUpdate({
      target: appSettings.id,
      set: { data: sql`${appSettings.data} || ${JSON.stringify(patch)}::jsonb`, updatedAt: new Date() },
    });
}
