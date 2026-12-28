"use client";

import { useState } from "react";
import type { CampaignCharacter } from "@/lib/db/queries/campaigns";
import { useT } from "@/lib/i18n";

/**
 * What the DM has typed in the quick actions. The party row, which is always
 * mounted, holds it, so folding the row or opening another character keeps a
 * half written item and the chosen XP and HP steps.
 */
export function useDmQuickActionDrafts() {
  const [xpAmount, setXpAmount] = useState("10");
  const [hpAmount, setHpAmount] = useState("1");
  const [itemName, setItemName] = useState("");
  const [itemDesc, setItemDesc] = useState("");
  return { xpAmount, setXpAmount, hpAmount, setHpAmount, itemName, setItemName, itemDesc, setItemDesc };
}

export type DmQuickActionDrafts = ReturnType<typeof useDmQuickActionDrafts>;

interface Props {
  char: CampaignCharacter;
  drafts: DmQuickActionDrafts;
  onAction: (action: Record<string, unknown>, onSuccess?: () => void) => void;
  isPending: boolean;
}

/** The DM's quick actions on a character in play: XP, healing and damage, and handing out a quest item. */
export function DmQuickActions({ char, drafts, onAction, isPending }: Props) {
  const { t } = useT();
  const { xpAmount, setXpAmount, hpAmount, setHpAmount, itemName, setItemName, itemDesc, setItemDesc } = drafts;
  const hp = char.data.hp;
  const maxHp = char.data.maxHp;
  const hpStep = Math.max(1, Math.floor(Number(hpAmount)) || 1);

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <div className="flex items-center gap-1">
          <input
            type="number"
            value={xpAmount}
            onChange={(e) => setXpAmount(e.target.value)}
            aria-label={t("campaign.xpAmount")}
            className="w-16 rounded border border-border bg-bg-base px-2 py-2 text-xs text-text-base text-center"
          />
          <button
            onClick={() => onAction({ action: "giveXp", characterId: char.id, amount: Number(xpAmount) })}
            disabled={isPending || !xpAmount}
            className="rounded bg-accent-gold/20 px-2 py-1 text-xs text-accent-gold hover:bg-accent-gold/30 disabled:opacity-50"
          >
            + XP
          </button>
          <button
            onClick={() => {
              if (window.confirm(t("campaign.resetXpConfirm", { name: char.name }))) {
                onAction({ action: "resetXp", characterId: char.id });
              }
            }}
            disabled={isPending}
            className="rounded bg-accent-red/10 px-2 py-1 text-xs text-accent-red hover:bg-accent-red/15 disabled:opacity-50"
          >
            {t("campaign.resetXp")}
          </button>
        </div>

        <div className="flex items-center gap-1">
          <input
            type="number"
            min={1}
            value={hpAmount}
            onChange={(e) => setHpAmount(e.target.value)}
            aria-label={t("campaign.hpAmount")}
            className="w-14 rounded border border-border bg-bg-base px-2 py-2 text-xs text-text-base text-center"
          />
          <button
            onClick={() => onAction({ action: "updateHp", characterId: char.id, delta: hpStep })}
            disabled={isPending || hp >= maxHp}
            className="rounded bg-accent-green/10 px-3 py-2 text-xs text-accent-green hover:bg-accent-green/15 disabled:opacity-50"
          >
            {t("campaign.heal")} +{hpStep}
          </button>
          <button
            onClick={() => onAction({ action: "updateHp", characterId: char.id, delta: -hpStep })}
            disabled={isPending || hp <= 0}
            className="rounded bg-accent-red/10 px-3 py-2 text-xs text-accent-red hover:bg-accent-red/15 disabled:opacity-50"
          >
            {t("campaign.damage")} −{hpStep}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 items-end">
        <div className="flex-1 min-w-[120px]">
          <label className="text-[10px] text-text-faint">{t("session.item")}</label>
          <input
            type="text"
            value={itemName}
            onChange={(e) => setItemName(e.target.value)}
            placeholder={t("common.namePlaceholder")} aria-label={t("common.namePlaceholder")}
            className="w-full rounded border border-border bg-bg-base px-2 py-1 text-xs text-text-base"
          />
        </div>
        <div className="flex-1 min-w-[120px]">
          <input
            type="text"
            value={itemDesc}
            onChange={(e) => setItemDesc(e.target.value)}
            placeholder={t("common.description")} aria-label={t("common.description")}
            className="w-full rounded border border-border bg-bg-base px-2 py-1 text-xs text-text-base"
          />
        </div>
        <button
          onClick={() => {
            if (!itemName.trim()) return;
            // Cleared only once it worked, so a failed give keeps what was typed.
            onAction(
              { action: "giveItem", characterId: char.id, item: { name: itemName.trim(), description: itemDesc.trim() } },
              () => {
                setItemName("");
                setItemDesc("");
              },
            );
          }}
          disabled={isPending || !itemName.trim()}
          className="rounded bg-accent-purple/20 px-2 py-1 text-xs text-accent-purple hover:bg-accent-purple/30 disabled:opacity-50"
        >
          {t("campaign.giveItem")}
        </button>
      </div>
    </>
  );
}
