"use client";

import { useT } from "@/lib/i18n";
import { languageName } from "@/lib/i18n/locales";
import { CATALOG_STATUS_LABEL_KEYS } from "@/lib/campaign/catalog";
import type { CatalogStatus } from "@/lib/schemas/ready-campaign";
import type { Locale } from "@/lib/schemas/preferences";
import { cn } from "@/lib/utils/cn";

const BADGE = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium";

/** The language a ready campaign is written in. */
export function CatalogLangBadge({ lang }: { lang: Locale }) {
  const { locale } = useT();
  return <span className={cn(BADGE, "bg-accent-purple/15 text-accent-purple")}>{languageName(lang, locale)}</span>;
}

/** A ready campaign's status in the admin's catalog: draft or published. */
export function CatalogStatusBadge({ status }: { status: CatalogStatus }) {
  const { t } = useT();
  return (
    <span className={cn(BADGE, status === "published" ? "bg-accent-green/15 text-accent-green" : "bg-bg-elevated text-text-muted")}>
      {t(CATALOG_STATUS_LABEL_KEYS[status])}
    </span>
  );
}
