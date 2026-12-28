"use client";

import { useT } from "@/lib/i18n";
import type { TranslationKey } from "@/lib/i18n";
import type { CampaignTab } from "@/lib/campaign/tabs";

const TAB_LABEL_KEYS: Record<CampaignTab, TranslationKey> = {
  overview: "campaign.tabOverview",
  party: "campaign.tabParty",
  sessions: "campaign.tabSessions",
  box: "campaign.tabBox",
};

interface CampaignTabBarProps {
  /** The tabs the page shows (campaignTabs). */
  tabs: readonly CampaignTab[];
  activeTab: CampaignTab;
  sessionCount: number;
  onTab: (tab: CampaignTab) => void;
}

/** The campaign page's tabs: Overview, Party, Sessions (with their count) and the stash; a ready campaign has no Party. */
export function CampaignTabBar({ tabs, activeTab, sessionCount, onTab }: CampaignTabBarProps) {
  const { t } = useT();
  return (
    <div className="flex gap-1 border-b border-border" role="tablist">
      {tabs.map((key) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={activeTab === key}
          onClick={() => onTab(key)}
          className={`px-4 py-2.5 text-sm font-medium transition-colors border-b-2 -mb-px ${
            activeTab === key
              ? "border-accent-gold text-accent-gold"
              : "border-transparent text-text-faint hover:text-text-muted"
          }`}
        >
          {t(TAB_LABEL_KEYS[key])}
          {key === "sessions" && sessionCount > 0 && (
            <span className="ml-1.5 text-xs text-text-faint"> ({sessionCount})</span>
          )}
        </button>
      ))}
    </div>
  );
}
