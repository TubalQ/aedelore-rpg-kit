"use client";

import Link from "next/link";
import { useT } from "@/lib/i18n";
import { LOCALE_INFO } from "@/lib/i18n/locales";
import { catalogLangFilterHref } from "@/lib/campaign/catalog";
import { LOCALES, type Locale } from "@/lib/schemas/preferences";
import { cn } from "@/lib/utils/cn";

const chip = (active: boolean): string =>
  cn(
    "inline-flex min-h-8 items-center rounded-full border px-3 text-xs transition-colors",
    active ? "border-accent-gold bg-accent-gold/15 text-accent-gold" : "border-border text-text-muted hover:text-text-base",
  );

/**
 * The language filter of a list of ready campaigns: All and every
 * language as plain links, so the choice lives in the URL (?lang=sv) and
 * works without JavaScript. Each language is named in its own language.
 */
export function CatalogLangFilter({ basePath, active }: { basePath: string; active: Locale | null }) {
  const { t } = useT();
  const choices: readonly (Locale | null)[] = [null, ...LOCALES];
  return (
    <nav aria-label={t("readyCampaign.langFilter")} className="flex flex-wrap gap-2">
      {choices.map((lang) => (
        <Link
          key={lang ?? "all"}
          prefetch={false}
          href={catalogLangFilterHref(basePath, lang)}
          aria-current={active === lang ? "page" : undefined}
          className={chip(active === lang)}
        >
          {lang ? <span lang={lang}>{LOCALE_INFO[lang].label}</span> : t("readyCampaign.langAll")}
        </Link>
      ))}
    </nav>
  );
}
