"use client";

import { useCallback, useState } from "react";
import { useSearchParams } from "next/navigation";

export const SHEET_TABS = [1, 2, 3] as const;
export type SheetTab = (typeof SHEET_TABS)[number];
const TAB_PARAM = "tab";

/** The tab `?tab=` names; anything else is Sheet I. */
export function parseSheetTab(value: string | null): SheetTab {
  return SHEET_TABS.find((tab) => String(tab) === value) ?? 1;
}

/**
 * The character sheet's open tab, kept in the URL (`?tab=1|2|3`) so a reload
 * or a shared link opens the same one. Switching replaces the history
 * entry with the native history API, which Next.js folds into its router: no
 * server round trip and no scroll. The tab is also held in state, so the sheet
 * renders it in the same click (the onboarding banner scrolls to Sheet II
 * on the next frame). Reading the search params needs a Suspense boundary
 * above the caller.
 */
export function useSheetTab(): [SheetTab, (tab: SheetTab) => void] {
  const fromUrl = parseSheetTab(useSearchParams().get(TAB_PARAM));
  const [tab, setTabState] = useState<SheetTab>(fromUrl);
  // A link to another tab of the same sheet changes the URL without a remount.
  const [seenUrl, setSeenUrl] = useState<SheetTab>(fromUrl);
  if (fromUrl !== seenUrl) {
    setSeenUrl(fromUrl);
    setTabState(fromUrl);
  }

  const setTab = useCallback((next: SheetTab) => {
    setTabState(next);
    setSeenUrl(next);
    const url = new URL(window.location.href);
    url.searchParams.set(TAB_PARAM, String(next));
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);

  return [tab, setTab];
}
