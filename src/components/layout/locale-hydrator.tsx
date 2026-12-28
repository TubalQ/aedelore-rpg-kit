"use client";

import { useEffect } from "react";
import { useLocaleStore, type Locale } from "@/stores/locale-store";

/** Reads this browser's language choice once; without one, `initial` (the language the server rendered). */
export function LocaleHydrator({ initial }: { initial: Locale }) {
  const hydrate = useLocaleStore((s) => s.hydrate);

  useEffect(() => {
    hydrate(initial);
  }, [hydrate, initial]);

  return null;
}
