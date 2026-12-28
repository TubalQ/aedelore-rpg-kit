"use client";

import { X } from "lucide-react";
import type { CampaignCharacter } from "@/lib/db/queries/campaigns";
import { useT } from "@/lib/i18n";

interface Props {
  char: CampaignCharacter;
  onAction: (action: Record<string, unknown>, onSuccess?: () => void) => void;
  isPending: boolean;
}

/** What the DM has given the character (quest items and DM equipment), each with a way to take it back. */
export function DmGivenList({ char, onAction, isPending }: Props) {
  const { t } = useT();
  if (char.data.questItems.length === 0 && char.data.dmEquipment.length === 0) return null;
  return (
    <div className="space-y-1">
      <p className="text-[10px] text-text-faint uppercase">{t("campaign.given")}</p>
      <div className="flex flex-wrap gap-1">
        {char.data.questItems.map((it, i) => (
          <span key={`qi-${i}`} className="inline-flex items-center gap-1 rounded bg-accent-purple/10 border border-accent-purple/30 px-1.5 py-0.5 text-[10px] text-accent-purple">
            {it.name}
            <button
              onClick={() => {
                if (window.confirm(t("campaign.removeGivenConfirm", { name: it.name }))) {
                  onAction({ action: "removeItem", characterId: char.id, itemName: it.name, stashId: it.stashId });
                }
              }}
              disabled={isPending}
              aria-label={`${t("common.remove")} ${it.name}`}
              className="text-accent-purple/60 hover:text-accent-red"
            >
              <X size={10} />
            </button>
          </span>
        ))}
        {char.data.dmEquipment.map((eq, i) => (
          <span key={`eq-${i}`} className="inline-flex items-center gap-1 rounded bg-accent-gold/10 border border-accent-gold/30 px-1.5 py-0.5 text-[10px] text-accent-gold">
            {eq.name}
            <button
              onClick={() => {
                if (window.confirm(t("campaign.removeGivenConfirm", { name: eq.name }))) {
                  onAction({ action: "removeEquipment", characterId: char.id, equipmentName: eq.name, stashId: eq.stashId });
                }
              }}
              disabled={isPending}
              aria-label={`${t("common.remove")} ${eq.name}`}
              className="text-accent-gold/60 hover:text-accent-red"
            >
              <X size={10} />
            </button>
          </span>
        ))}
      </div>
    </div>
  );
}
