"use client";

import { useSearchParams } from "next/navigation";
import { useT } from "@/lib/i18n";
import { loadErrorMessage } from "@/lib/api/error-message";
import { usePublishedCampaigns } from "@/hooks/useReadyCampaigns";
import { CATALOG_LANG_PARAM, filterByCatalogLang, parseCatalogLangFilter } from "@/lib/campaign/catalog";
import { ReadyCampaignCard } from "./ready-campaign-card";
import { CatalogStatusBadge } from "./catalog-badges";
import { CatalogLangFilter } from "./catalog-lang-filter";

/** Publicerade kampanjer: the admin's ready campaigns, drafts included, filtered on language by ?lang=. */
export function PublishedCampaignList() {
  const { t } = useT();
  const { data, isLoading, error } = usePublishedCampaigns();
  const lang = parseCatalogLangFilter(useSearchParams().get(CATALOG_LANG_PARAM));

  if (isLoading) return <p className="text-text-muted">{t("readyCampaign.loading")}</p>;
  if (error && !data) return <p className="text-accent-red">{loadErrorMessage(error, "readyCampaign.loadError", "readyCampaign.notFound")}</p>;
  if (!data || data.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-bg-surface p-6 text-center">
        <p className="text-text-muted">{t("publishedCampaign.empty")}</p>
        <p className="mt-2 text-sm text-text-faint">{t("publishedCampaign.emptyHint")}</p>
      </div>
    );
  }
  const shown = filterByCatalogLang(data, lang);

  return (
    <div className="space-y-4">
      <CatalogLangFilter basePath="/published-campaigns" active={lang} />
      {shown.length === 0 ? (
        <p className="text-text-muted">{t("readyCampaign.noneInLang")}</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((c) => (
            <ReadyCampaignCard key={c.id} campaign={c} href={`/published-campaigns/${c.id}`} badge={<CatalogStatusBadge status={c.status} />} />
          ))}
        </div>
      )}
    </div>
  );
}
