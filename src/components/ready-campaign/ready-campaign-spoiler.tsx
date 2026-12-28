"use client";

import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";

// A ready campaign is written for the game master: its content is
// closed behind a spoiler notice, the summary of a <details> like the wiki's
// GmNotice, so one click opens it.
export function ReadyCampaignSpoilerNotice({ children }: { children: ReactNode }) {
  const { t } = useT();
  return (
    <details className="group/spoiler">
      <summary className="block cursor-pointer list-none rounded-lg border border-accent-gold/40 bg-bg-surface p-6 group-open/spoiler:hidden [&::-webkit-details-marker]:hidden">
        <span className="block font-display text-xl text-accent-gold">{t("readyCampaign.spoilerTitle")}</span>
        <span className="mt-2 block text-sm text-text-muted">{t("readyCampaign.spoilerText")}</span>
        <span className="mt-4 inline-block rounded-md bg-accent-gold px-4 py-2 text-sm font-semibold text-bg-base transition-all hover:brightness-110">
          {t("readyCampaign.spoilerContinue")}
        </span>
      </summary>
      {children}
    </details>
  );
}
