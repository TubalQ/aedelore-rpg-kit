"use client";

import { useT } from "@/lib/i18n";
import { STASH_KIND_LABEL_KEYS } from "@/lib/stash/status";
import { readyStashCard } from "@/lib/campaign/ready-view";
import type { ReadyCampaignStashEntry } from "@/lib/schemas/ready-campaign";
import { StashEquipmentView } from "@/components/stash/stash-equipment-view";
import { StashEnemyView } from "@/components/stash/stash-enemy-view";

/** A ready campaign's stash, read only: every entry with its kind, name, role, stats and description. */
export function ReadyCampaignStashList({ stash }: { stash: readonly ReadyCampaignStashEntry[] }) {
  const { t } = useT();
  if (stash.length === 0) return <p className="text-sm text-text-faint">{t("readyCampaign.stashEmpty")}</p>;
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {stash.map(readyStashCard).map((card) => (
        <li key={card.id} className="space-y-2 rounded-lg border border-border bg-bg-surface p-4">
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-faint">{t(STASH_KIND_LABEL_KEYS[card.kind])}</span>
          <h3 className="font-semibold text-text-base">{card.name}</h3>
          {card.role && <p className="text-sm text-text-muted">{card.role}</p>}
          {card.equipment && <StashEquipmentView eq={card.equipment} />}
          {card.enemy && <StashEnemyView enemy={card.enemy} />}
          {card.description && <p className="whitespace-pre-line text-sm text-text-muted">{card.description}</p>}
        </li>
      ))}
    </ul>
  );
}
