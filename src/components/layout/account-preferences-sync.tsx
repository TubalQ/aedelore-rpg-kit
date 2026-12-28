"use client";

import { useSession } from "next-auth/react";
import { useAccountPreferencesSync } from "@/hooks/useAccountPreferences";

/** Signed in: the palette and language follow the account. */
export function AccountPreferencesSync(): null {
  const { data, status } = useSession();
  useAccountPreferencesSync(status === "authenticated" ? data.user.id : null);
  return null;
}
