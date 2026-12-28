"use client";

import { useSearchParams } from "next/navigation";
import { useT } from "@/lib/i18n";
import { loadErrorMessage } from "@/lib/api/error-message";
import { useReadyCampaigns } from "@/hooks/useReadyCampaigns";
import { CATALOG_LANG_PARAM, filterByCatalogLang, parseCatalogLangFilter } from "@/lib/campaign/catalog";
import { ReadyCampaignCard } from "./ready-campaign-card";
import { CatalogLangFilter } from "./catalog-lang-filter";

/** Färdiga kampanjer: the published ready campaigns as cards, filtered on language by ?lang=. */
export function ReadyCampaignList() {
  const { t } = useT();
  const { data, isLoading, error } = useReadyCampaigns();
  const lang = parseCatalogLangFilter(useSearchParams().get(CATALOG_LANG_PARAM));

  if (isLoading) return <p className="text-text-muted">{t("readyCampaign.loading")}</p>;
  if (error && !data) return <p className="text-accent-red">{loadErrorMessage(error, "readyCampaign.loadError", "readyCampaign.notFound")}</p>;
  if (!data || data.length === 0) return <p className="text-text-muted">{t("readyCampaign.empty")}</p>;
  const shown = filterByCatalogLang(data, lang);

  return (
    <div className="space-y-4">
      <CatalogLangFilter basePath="/ready-campaigns" active={lang} />
      {shown.length === 0 ? (
        <p className="text-text-muted">{t("readyCampaign.noneInLang")}</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((c) => (
            <ReadyCampaignCard key={c.id} campaign={c} href={`/ready-campaigns/${c.id}`} />
          ))}
        </div>
      )}
    </div>
  );
}
