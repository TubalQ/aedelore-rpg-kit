import type { ThemeMode } from "@/lib/domain/themes";
import type { Locale, UpdateUserPreferencesInput, UserPreferences } from "@/lib/schemas/preferences";

// ---------------------------------------------------------------------------
// Which of the account and this browser wins, per preference, when a signed-in
// page has read the account. The account wins: it is what the person
// chose last, on any device. This browser's value goes to the account only
// when the account has none yet (the first device after the change, carrying
// a choice made before preferences followed the account), or when the person
// changed it on this page before the account had been read.
//
// The language is the exception to "another account's choice is not this
// one's": it is the language of whoever sits at this browser, chosen on the
// public pages or in the language switch before the account existed. An
// account without one takes it (a new account opened in English despite
// the language cookie).
// ---------------------------------------------------------------------------

/** One preference as this browser has it. */
export interface LocalPreference<V extends string> {
  /** Unset: nothing here (a mode whose palette was never chosen). */
  value: V | undefined;
  /** Chosen in this browser (stored), not just the default. */
  chosenHere: boolean;
  /** Changed on this page while the account was still being read. */
  changedBeforeSync: boolean;
}

export interface ReconcileInput {
  account: UserPreferences;
  local: {
    theme: LocalPreference<string>;
    themeLight: LocalPreference<string>;
    themeDark: LocalPreference<string>;
    locale: LocalPreference<Locale>;
  };
  /** This browser's stored choice is this account's (or from before accounts kept one). */
  localIsThisUsers: boolean;
  /** Whether a palette id names a live palette, and one of the mode if given. */
  themeExists: (id: string, mode?: ThemeMode) => boolean;
}

export interface ReconcilePlan {
  /** Values to show here, taken from the account. */
  apply: UserPreferences;
  /** Values to save on the account, taken from here. Empty: nothing to save. */
  save: Partial<UpdateUserPreferencesInput>;
}

function decide<V extends string>(
  accountValue: V | undefined,
  local: LocalPreference<V>,
  localIsThisUsers: boolean,
): "apply" | "save" | "none" {
  if (local.changedBeforeSync && local.value !== undefined) return accountValue === local.value ? "none" : "save";
  if (accountValue !== undefined) return accountValue === local.value ? "none" : "apply";
  return local.chosenHere && localIsThisUsers && local.value !== undefined ? "save" : "none";
}

/** The palette preferences, and the mode each must have (none for the active one). */
const PALETTE_KEYS = [
  ["theme", undefined],
  ["themeLight", "light"],
  ["themeDark", "dark"],
] as const;

export function reconcilePreferences(input: ReconcileInput): ReconcilePlan {
  const { account, local, localIsThisUsers } = input;
  const plan: ReconcilePlan = { apply: {}, save: {} };

  for (const [key, mode] of PALETTE_KEYS) {
    const stored = account[key];
    // A palette the system no longer has, or one no longer of its mode, is not applied.
    const accountValue = stored !== undefined && input.themeExists(stored, mode) ? stored : undefined;
    const here = local[key].value;
    const decision = decide(accountValue, local[key], localIsThisUsers);
    if (decision === "apply" && accountValue !== undefined) plan.apply[key] = accountValue;
    if (decision === "save" && here !== undefined) plan.save[key] = here;
  }

  const locale = decide(account.locale, local.locale, true);
  if (locale === "apply" && account.locale !== undefined) plan.apply.locale = account.locale;
  if (locale === "save" && local.locale.value !== undefined) plan.save.locale = local.locale.value;

  return plan;
}
