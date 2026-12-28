"use client";

import { ScrollText } from "lucide-react";
import { useT } from "@/lib/i18n";
import { useMoveToCatalogAction } from "@/hooks/useReadyCampaigns";

/** An admin's campaign without players can become a draft in Publicerade kampanjer. */
export function MoveToCatalog({ campaignId }: { campaignId: number }) {
  const { t } = useT();
  const { run, pending } = useMoveToCatalogAction(campaignId);
  return (
    <section className="space-y-2 rounded-lg border border-border bg-bg-surface p-4">
      <p className="text-sm text-text-muted">{t("publishedCampaign.moveHint")}</p>
      <button
        type="button"
        onClick={run}
        disabled={pending}
        className="inline-flex items-center gap-2 rounded-lg border border-accent-purple px-3 py-1.5 text-sm text-accent-purple hover:bg-accent-purple/10 disabled:opacity-50 pointer-coarse:min-h-11"
      >
        <ScrollText size={14} aria-hidden="true" />
        {t("publishedCampaign.moveToCatalog")}
      </button>
    </section>
  );
}
