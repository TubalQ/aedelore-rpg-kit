"use client";

import { useT } from "@/lib/i18n";

/** Says that the server has a newer copy than the one being edited, with a way to load it. */
export function NewerOnServer({ onLoad }: { onLoad: () => void }) {
  const { t } = useT();
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-md border border-accent-gold/40 bg-bg-surface px-3 py-2 text-sm text-text-base">
      <span>{t("admin.newerOnServer")}</span>
      <button type="button" onClick={onLoad} className="rounded-md border border-border px-3 py-1 text-sm text-text-muted hover:border-accent-gold hover:text-accent-gold">
        {t("admin.loadNewer")}
      </button>
    </div>
  );
}
