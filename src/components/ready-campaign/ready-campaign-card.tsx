"use client";

import Link from "next/link";
import { ScrollText } from "lucide-react";
import { useT } from "@/lib/i18n";
import type { ReadyCampaignSummary } from "@/lib/schemas/ready-campaign";
import { CatalogLangBadge } from "./catalog-badges";

interface ReadyCampaignCardProps {
  campaign: ReadyCampaignSummary;
  href: string;
  /** Next to the language: a draft's status in the admin's catalog. */
  badge?: React.ReactNode;
}

/** A ready campaign in a list: name, description, language and sessions; the whole card opens it. */
export function ReadyCampaignCard({ campaign, href, badge }: ReadyCampaignCardProps) {
  const { t } = useT();
  return (
    <div className="group relative flex flex-col gap-2 rounded-lg border border-border bg-bg-surface p-4 transition-colors hover:border-accent-gold focus-within:border-accent-gold">
      <h2 className="text-lg font-semibold text-text-base">
        <Link href={href} className="after:absolute after:inset-0 after:content-[''] focus:outline-none">
          {campaign.name}
        </Link>
      </h2>
      {campaign.description && <p className="line-clamp-3 text-sm text-text-muted">{campaign.description}</p>}
      <div className="mt-auto flex flex-wrap items-center gap-2 text-xs text-text-faint">
        {badge}
        <CatalogLangBadge lang={campaign.lang} />
        <span className="flex items-center gap-1">
          <ScrollText size={12} aria-hidden="true" />
          {campaign.sessionCount} {t(campaign.sessionCount === 1 ? "campaign.sessionsOne" : "campaign.sessionsMany")}
        </span>
      </div>
    </div>
  );
}
