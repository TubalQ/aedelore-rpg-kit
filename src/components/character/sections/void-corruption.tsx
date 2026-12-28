"use client";

import { useT } from "@/lib/i18n";
import { gmTakesOverAt } from "@/lib/domain/void-corruption";

/**
 * From the stage where the DM takes over (the gmTakesOver stage), the top of the sheet
 * says so, on both of its tabs. The meter itself sits among the vitals
 * (../void-vital.tsx).
 */
export function VoidTakeoverNotice({ name, level }: { name: string; level: number }) {
  const { t } = useT();
  if (!gmTakesOverAt(level)) return null;
  return (
    <p role="status" className="mt-3.5 border border-accent-red/50 bg-accent-red/10 px-3 py-2 text-sm text-accent-red">
      {t("void.gmTakesOver", { name })}
    </p>
  );
}
