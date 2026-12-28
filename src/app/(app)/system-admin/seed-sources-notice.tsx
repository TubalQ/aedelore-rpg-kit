"use client";

import { useT } from "@/lib/i18n";
import { useKindSources } from "@/hooks/useKindSources";
import { SPECS } from "./specs";

/**
 * The kinds the game reads from the bundled seed instead of the database, and
 * why: the reads fall back without an error, so this is where the admin
 * sees it. Nothing when every kind has a valid row.
 */
export function SeedSourcesNotice() {
  const { t } = useT();
  const { data, isError } = useKindSources();
  const onSeed = (data?.kinds ?? []).flatMap((k) => (k.source === "seed" ? [k] : []));
  if (!isError && onSeed.length === 0) return null;

  return (
    <div role="status" className="rounded-md border border-accent-gold/40 bg-accent-gold/10 p-3 text-sm">
      {isError ? (
        <p className="text-text-base">{t("admin.seedSources.failed")}</p>
      ) : (
        <>
          <p className="font-semibold text-accent-gold">{t("admin.seedSources.title")}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-text-muted">
            {onSeed.map((k) => (
              <li key={k.kind}>
                <span className="text-text-base">{Object.hasOwn(SPECS, k.kind) ? SPECS[k.kind].label : k.kind}</span>
                {": "}
                {t(`admin.seedSources.${k.reason}`)}
                {k.issues.length > 0 && <span className="block font-mono text-xs">{k.issues.join("; ")}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
