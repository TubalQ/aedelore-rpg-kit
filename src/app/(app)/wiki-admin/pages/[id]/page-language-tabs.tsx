"use client";

import { useT } from "@/lib/i18n";
import type { Locale } from "@/lib/schemas/preferences";
import { cn } from "@/lib/utils/cn";

const TABS: readonly { id: Locale; label: "wikiAdmin.langEnglish" | "wikiAdmin.langSwedish" }[] = [
  { id: "en", label: "wikiAdmin.langEnglish" },
  { id: "sv", label: "wikiAdmin.langSwedish" },
];

/** The id of a language's panel, for aria-controls. */
export const languagePanelId = (base: string, lang: Locale): string => `${base}-${lang}`;

interface Props {
  lang: Locale;
  onChange: (lang: Locale) => void;
  /** Whether the page has a Swedish version saved (a dot on its tab). */
  hasSv: boolean;
  /** The base id of the panels (languagePanelId). */
  panelBase: string;
}

/** The page editor's two language versions: English and Swedish, each with its own fields and text. */
export function PageLanguageTabs({ lang, onChange, hasSv, panelBase }: Props) {
  const { t } = useT();
  return (
    <div role="tablist" aria-label={t("wikiAdmin.languageTabs")} className="flex gap-1 border-b border-border">
      {TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          id={`${languagePanelId(panelBase, tab.id)}-tab`}
          aria-selected={lang === tab.id}
          aria-controls={languagePanelId(panelBase, tab.id)}
          onClick={() => onChange(tab.id)}
          className={cn(
            "-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium transition-colors",
            lang === tab.id ? "border-accent-gold text-accent-gold" : "border-transparent text-text-muted hover:text-text-base",
          )}
        >
          {t(tab.label)}
          {tab.id === "sv" && hasSv && (
            <>
              <span aria-hidden="true" title={t("wikiAdmin.svBadgeTitle")} className="h-1.5 w-1.5 rounded-full bg-accent-gold" />
              <span className="sr-only">{t("wikiAdmin.svBadgeTitle")}</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
}
