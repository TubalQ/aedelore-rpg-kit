"use client";

import { useT } from "@/lib/i18n";

/**
 * Shown by a route's loading.tsx while the next page loads, so a slow
 * navigation never leaves the old page standing without a word.
 */
export function PageLoading() {
  const { t } = useT();
  return (
    <div role="status" aria-live="polite" className="space-y-4">
      <p className="text-sm text-text-muted">{t("common.loading")}</p>
      <div aria-hidden="true" className="space-y-4 motion-safe:animate-pulse">
        <div className="h-8 w-1/3 rounded bg-bg-elevated" />
        <div className="h-4 w-2/3 rounded bg-bg-surface" />
        <div className="h-32 rounded-lg border border-border bg-bg-surface" />
        <div className="h-32 rounded-lg border border-border bg-bg-surface" />
      </div>
    </div>
  );
}
