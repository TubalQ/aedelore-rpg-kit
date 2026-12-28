"use client";

import Link from "next/link";
import { Download } from "lucide-react";
import { useT } from "@/lib/i18n";
import { loadErrorMessage } from "@/lib/api/error-message";
import { useImportReadyCampaignAction, useReadyCampaign } from "@/hooks/useReadyCampaigns";
import { CatalogLangBadge } from "./catalog-badges";
import { ReadyCampaignSpoilerNotice } from "./ready-campaign-spoiler";
import { ReadyCampaignSessionView } from "./ready-campaign-session";
import { ReadyCampaignStashList } from "./ready-campaign-stash";

/** One ready campaign to read: its description, then its sessions and stash behind a spoiler notice, and Importera. */
export function ReadyCampaignReader({ id }: { id: number }) {
  const { t } = useT();
  const { data, isLoading, error } = useReadyCampaign(id);
  const importAction = useImportReadyCampaignAction(id);

  if (isLoading) return <p className="text-text-muted">{t("readyCampaign.loading")}</p>;
  if (error && !data) return <p className="text-accent-red">{loadErrorMessage(error, "readyCampaign.loadError", "readyCampaign.notFound")}</p>;
  if (!data) return <p className="text-accent-red">{t("readyCampaign.notFound")}</p>;
  const { campaign, sessions, stash } = data;

  return (
    <div className="space-y-6">
      <Link href="/ready-campaigns" className="text-sm text-text-muted hover:text-accent-gold">
        ← {t("readyCampaign.back")}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <h1 className="text-2xl font-bold text-text-base">{campaign.name}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-text-faint">
            <CatalogLangBadge lang={campaign.lang} />
            <span>{campaign.sessionCount} {t(campaign.sessionCount === 1 ? "campaign.sessionsOne" : "campaign.sessionsMany")}</span>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <button
            type="button"
            onClick={importAction.run}
            disabled={importAction.pending}
            className="inline-flex items-center gap-2 rounded-lg bg-accent-gold px-4 py-2 text-sm font-semibold text-bg-base hover:bg-accent-gold/80 disabled:opacity-50 pointer-coarse:min-h-11"
          >
            <Download size={16} aria-hidden="true" />
            {importAction.pending ? t("readyCampaign.importing") : t("readyCampaign.import")}
          </button>
          <span className="text-xs text-text-faint">{t("readyCampaign.importHint")}</span>
        </div>
      </div>
      {campaign.description && <p className="whitespace-pre-line text-text-muted">{campaign.description}</p>}

      <ReadyCampaignSpoilerNotice>
        <div className="space-y-6">
          {sessions.length === 0 ? (
            <p className="text-sm text-text-faint">{t("readyCampaign.noSessions")}</p>
          ) : (
            sessions.map((s) => <ReadyCampaignSessionView key={s.sessionNumber} session={s} />)
          )}
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-text-base">{t("readyCampaign.stash")}</h2>
            <ReadyCampaignStashList stash={stash} />
          </section>
        </div>
      </ReadyCampaignSpoilerNotice>
    </div>
  );
}
