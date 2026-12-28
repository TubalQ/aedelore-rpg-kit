"use client";

import { useId } from "react";
import { useT } from "@/lib/i18n";
import { useUpdateCatalogCampaign } from "@/hooks/useReadyCampaigns";
import { languageName } from "@/lib/i18n/locales";
import { CATALOG_STATUS_LABEL_KEYS } from "@/lib/campaign/catalog";
import { CATALOG_STATUSES, CatalogStatusSchema, type CatalogStatus } from "@/lib/schemas/ready-campaign";
import { LOCALES, LocaleSchema, type Locale } from "@/lib/schemas/preferences";

interface CatalogControlsProps {
  campaignId: number;
  status: CatalogStatus;
  lang: Locale;
}

const SELECT =
  "rounded-lg border border-border bg-bg-base px-3 py-2 text-sm text-text-base focus:border-accent-gold focus:outline-none disabled:opacity-50";

/** A ready campaign's status (draft or published) and language, in the admin's catalog. */
export function CatalogControls({ campaignId, status, lang }: CatalogControlsProps) {
  const { t, locale } = useT();
  const fid = useId();
  const update = useUpdateCatalogCampaign(campaignId);

  return (
    <section className="space-y-3 rounded-lg border border-border bg-bg-surface p-4">
      <h2 className="text-lg font-semibold text-text-base">{t("publishedCampaign.title")}</h2>
      <div className="flex flex-wrap gap-4">
        <label htmlFor={`${fid}-status`} className="flex flex-col gap-1 text-sm text-text-muted">
          {t("publishedCampaign.status")}
          <select
            id={`${fid}-status`}
            className={SELECT}
            value={status}
            disabled={update.isPending}
            onChange={(e) => update.mutate({ status: CatalogStatusSchema.parse(e.target.value) })}
          >
            {CATALOG_STATUSES.map((s) => (
              <option key={s} value={s}>{t(CATALOG_STATUS_LABEL_KEYS[s])}</option>
            ))}
          </select>
        </label>
        <label htmlFor={`${fid}-lang`} className="flex flex-col gap-1 text-sm text-text-muted">
          {t("publishedCampaign.language")}
          <select
            id={`${fid}-lang`}
            className={SELECT}
            value={lang}
            disabled={update.isPending}
            onChange={(e) => update.mutate({ lang: LocaleSchema.parse(e.target.value) })}
          >
            {LOCALES.map((l) => (
              <option key={l} value={l}>{languageName(l, locale)}</option>
            ))}
          </select>
        </label>
      </div>
      <p className="text-xs text-text-faint">{t("publishedCampaign.laterImportsOnly")}</p>
    </section>
  );
}
