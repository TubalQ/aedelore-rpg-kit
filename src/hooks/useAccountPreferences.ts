"use client";

import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { translate } from "@/lib/i18n";
import { reconcilePreferences } from "@/lib/preferences/reconcile";
import { THEME_MODES } from "@/lib/domain/themes";
import {
  PREFERENCE_KEYS,
  THEME_MODE_KEY,
  type PreferenceKey,
  type UpdateUserPreferencesInput,
  type UserPreferences,
} from "@/lib/schemas/preferences";
import { readStored, writeStored } from "@/lib/utils/safe-storage";
import { useLocaleStore } from "@/stores/locale-store";
import { isThemeId, themeModeOf, useThemeStore } from "@/stores/theme-store";
import { useToastStore } from "@/stores/toast-store";

// The palette, the palette the light/dark toggle lands on in each mode, and
// the language follow the account.
//
// Before sign-in, and for visitors, they come from localStorage as before
// (<ThemeScript> paints the stored palette before first render, so nothing
// flashes). Once a signed-in page has read the account, the account's values
// replace this browser's where they differ (reconcilePreferences), and from
// then on every change the person makes is saved on the account. The account
// is read once per page load: a change on another device shows at the next.

export const ACCOUNT_PREFERENCES_KEY = ["account", "preferences"] as const;
const PREFERENCES_URL = "/api/account/preferences";

/** Which account this browser's stored palette and language were last synced with. */
const OWNER_KEY = "aedelore-preferences-user";

const noChanges = (): Record<PreferenceKey, boolean> => ({ theme: false, themeLight: false, themeDark: false, locale: false });

export function useAccountPreferencesSync(userId: string | null): void {
  const qc = useQueryClient();
  const themeReady = useThemeStore((s) => s.hydrated);
  const localeReady = useLocaleStore((s) => s.hydrated);

  const { data, error } = useQuery({
    queryKey: [...ACCOUNT_PREFERENCES_KEY, userId],
    queryFn: () => api<UserPreferences>(PREFERENCES_URL),
    enabled: userId !== null,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  // One save at a time, in order (scope): quick changes land as made.
  const { mutate: save } = useMutation({
    mutationFn: (patch: UpdateUserPreferencesInput) =>
      api<UserPreferences>(PREFERENCES_URL, { method: "PATCH", body: patch }),
    scope: { id: "account-preferences" },
    onSuccess: (saved) => qc.setQueryData([...ACCOUNT_PREFERENCES_KEY, userId], saved),
  });

  const syncedFor = useRef<string | null>(null);
  const changedBeforeSync = useRef<Record<PreferenceKey, boolean>>(noChanges());
  const applying = useRef(false);
  const currentUser = useRef<string | null>(null);

  // Signing out or switching account forgets what was changed for the last
  // one. Null to an id (the session has just been read) keeps it: a change
  // made while the session was still loading is this person's.
  useEffect(() => {
    const previous = currentUser.current;
    currentUser.current = userId;
    if (previous !== null && previous !== userId) {
      changedBeforeSync.current = noChanges();
      syncedFor.current = null;
    }
  }, [userId]);

  // The person's own changes: saved once synced, remembered until then, from
  // the first render on, so also while the session is still loading.
  useEffect(() => {
    const changed = (patch: UpdateUserPreferencesInput): void => {
      if (applying.current) return;
      const user = currentUser.current;
      if (user === null || syncedFor.current !== user) {
        for (const key of PREFERENCE_KEYS) if (patch[key] !== undefined) changedBeforeSync.current[key] = true;
        return;
      }
      save(patch);
    };
    // A palette change also moves the memory of its mode: one save for both.
    const offTheme = useThemeStore.subscribe((s, prev) => {
      if (!prev.hydrated) return;
      const patch: UpdateUserPreferencesInput = {};
      if (s.themeId !== prev.themeId) patch.theme = s.themeId;
      for (const mode of THEME_MODES) {
        const id = s.perMode[mode];
        if (id !== undefined && id !== prev.perMode[mode]) patch[THEME_MODE_KEY[mode]] = id;
      }
      if (PREFERENCE_KEYS.some((key) => patch[key] !== undefined)) changed(patch);
    });
    const offLocale = useLocaleStore.subscribe((s, prev) => {
      if (prev.hydrated && s.locale !== prev.locale) changed({ locale: s.locale });
    });
    return () => {
      offTheme();
      offLocale();
    };
  }, [save]);

  // Once per account and page load: the account's values replace this browser's.
  useEffect(() => {
    if (userId === null || !data || !themeReady || !localeReady || syncedFor.current === userId) return;
    const owner = readStored(OWNER_KEY);
    const localIsThisUsers = owner === null || owner === userId;
    // Another account's palette in this browser is not this one's: it goes
    // first, so that what the account lacks shows as the default and is never
    // taken for this account's own choice on the next load (the owner is
    // rewritten below). A change made here before the sync is kept. The
    // language stays: it is the reader's, and an account without one takes it
    // (reconcilePreferences).
    if (!localIsThisUsers) {
      const changed = changedBeforeSync.current;
      applying.current = true;
      try {
        if (!changed.theme && !changed.themeLight && !changed.themeDark) useThemeStore.getState().forgetChoice();
      } finally {
        applying.current = false;
      }
    }
    const theme = useThemeStore.getState();
    const locale = useLocaleStore.getState();
    const perMode = (mode: (typeof THEME_MODES)[number]) => {
      const value = theme.perMode[mode];
      return { value, chosenHere: value !== undefined, changedBeforeSync: changedBeforeSync.current[THEME_MODE_KEY[mode]] };
    };
    const plan = reconcilePreferences({
      account: data,
      local: {
        theme: { value: theme.themeId, chosenHere: theme.chosenHere, changedBeforeSync: changedBeforeSync.current.theme },
        themeLight: perMode("light"),
        themeDark: perMode("dark"),
        locale: { value: locale.locale, chosenHere: locale.chosenHere, changedBeforeSync: changedBeforeSync.current.locale },
      },
      localIsThisUsers,
      themeExists: (id, mode) => isThemeId(id) && (mode === undefined || themeModeOf(id) === mode),
    });
    applying.current = true;
    try {
      // The palette first: showing it also moves its mode's memory, which the
      // account's own memory per mode then overrides.
      if (plan.apply.theme !== undefined) theme.setTheme(plan.apply.theme);
      for (const mode of THEME_MODES) {
        const id = plan.apply[THEME_MODE_KEY[mode]];
        if (id !== undefined) theme.rememberForMode(mode, id);
      }
      if (plan.apply.locale !== undefined) locale.setLocale(plan.apply.locale);
    } finally {
      applying.current = false;
    }
    writeStored(OWNER_KEY, userId);
    syncedFor.current = userId;
    if (PREFERENCE_KEYS.some((key) => plan.save[key] !== undefined)) save(plan.save);
  }, [userId, data, themeReady, localeReady, save]);

  // Rule 4: never silent. This browser's palette and language stay meanwhile.
  useEffect(() => {
    if (!error) return;
    useToastStore.getState().addToast(translate("settings.preferencesLoadError", useLocaleStore.getState().locale), "error");
  }, [error]);
}
