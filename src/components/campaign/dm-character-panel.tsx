"use client";

import { useState } from "react";
import { runDmControl, useCampaignCharacters, useDmCharacterControl } from "@/hooks/useCampaigns";
import type { CampaignCharacter } from "@/lib/db/queries/campaigns";
import { DmBuildView } from "./dm-build-view";
import { DmGiveEquipmentForm } from "./dm-give-equipment-form";
import { DmGivenList } from "./dm-given-list";
import { DmLockToggles, LockIcon } from "./dm-locks";
import { DmOverBudget } from "./dm-over-budget";
import { DmQuickActions, useDmQuickActionDrafts } from "./dm-quick-actions";
import { DmRenameField } from "./dm-rename-field";
import { DmVoidControl } from "./dm-void-control";
import { DmReleaseLongRest, DmRestStealState } from "./dm-rest-steal";
import { useT, tRace, tClass } from "@/lib/i18n";
import { loadErrorMessage } from "@/lib/api/error-message";
import Link from "next/link";

interface DmCharacterPanelProps {
  campaignId: number;
}

export function DmCharacterPanel({ campaignId }: DmCharacterPanelProps) {
  const { data: characters, isLoading, error } = useCampaignCharacters(campaignId);
  const controlMutation = useDmCharacterControl(campaignId);
  // null = inget val ännu → första karaktären auto-expanderas; "none" = aktivt ihopfälld
  const [expandedId, setExpandedId] = useState<number | "none" | null>(null);
  const { t } = useT();

  if (isLoading) return <p className="text-sm text-text-muted">{t("campaign.loadingCharacters")}</p>;
  if (error && !characters) return <p className="text-sm text-accent-red">{loadErrorMessage(error, "campaign.loadCharactersError", "campaign.notFound")}</p>;
  if (!characters || characters.length === 0) {
    return <p className="text-sm text-text-faint">{t("campaign.noCharactersInCampaign")}</p>;
  }

  const effectiveExpandedId = expandedId === null ? characters[0].id : expandedId === "none" ? null : expandedId;

  return (
    <div className="space-y-3">
      <DmReleaseLongRest campaignId={campaignId} />
      {characters.map((char) => (
        <CharacterRow
          key={char.id}
          char={char}
          expanded={effectiveExpandedId === char.id}
          campaignId={campaignId}
          onToggle={() => setExpandedId(effectiveExpandedId === char.id ? "none" : char.id)}
          onAction={(action, onSuccess) => runDmControl(controlMutation, action, { onSuccess })}
          // Only the row the running action belongs to waits; the others stay usable.
          isPending={controlMutation.isPending && controlMutation.variables?.characterId === char.id}
        />
      ))}
    </div>
  );
}

interface CharacterRowProps {
  char: CampaignCharacter;
  campaignId: number;
  expanded: boolean;
  onToggle: () => void;
  onAction: (action: Record<string, unknown>, onSuccess?: () => void) => void;
  isPending: boolean;
}

function CharacterRow({ char, campaignId, expanded, onToggle, onAction, isPending }: CharacterRowProps) {
  const { t, locale } = useT();
  // Kept here, outside the expanded part, so a fold keeps what the DM typed.
  const drafts = useDmQuickActionDrafts();

  const hp = char.data.hp;
  const maxHp = char.data.maxHp;
  const hpPercent = maxHp > 0 ? Math.round((hp / maxHp) * 100) : 0;
  const hpColor = hpPercent > 50 ? "bg-accent-green" : hpPercent > 25 ? "bg-accent-gold" : "bg-accent-red";
  const subtitle =
    [char.data.race && tRace(char.data.race, locale), char.data.class && tClass(char.data.class, locale)].filter(Boolean).join(" / ") ||
    t("campaign.notSelected");
  const lockSummary = [
    [t("raceClass.title"), char.raceClassLocked],
    [t("progression.attributes"), char.attributesLocked],
    [t("progression.abilities"), char.abilitiesLocked],
  ] as const;

  return (
    <div className="rounded-lg border border-border bg-bg-surface overflow-hidden">
      <button
        onClick={onToggle}
        aria-expanded={expanded}
        aria-controls={`dm-character-${char.id}`}
        className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-bg-base/50 transition-colors"
      >
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-text-base truncate">{char.name}</span>
            <span className="text-xs text-text-faint">({t("campaign.playedBy", { name: char.playerName ?? t("campaign.unnamedPlayer") })})</span>
          </div>
          <p className="text-xs text-text-muted">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 shrink-0 max-w-[55%] sm:max-w-none">
          <div className="text-right">
            <p className="text-xs text-text-faint">HP</p>
            <div className="flex items-center gap-1.5">
              <div className="w-16 h-1.5 bg-bg-base rounded-full overflow-hidden">
                <div className={`h-full ${hpColor} rounded-full`} style={{ width: `${hpPercent}%` }} />
              </div>
              <span className="text-xs text-text-base font-mono">{hp}/{maxHp}</span>
            </div>
          </div>

          <div className="text-right">
            <p className="text-xs text-text-faint">XP</p>
            <span className="text-xs text-accent-gold font-mono">{char.xp}</span>
          </div>

          <DmOverBudget char={char} />

          <div className="hidden sm:flex gap-1" aria-label={t("campaign.lockedSteps")}>
            {lockSummary.map(([label, locked]) => (
              <LockIcon key={label} locked={locked} label={label} />
            ))}
          </div>

          <span className="text-accent-gold text-xs">{t("campaign.manage")} {expanded ? "▲" : "▼"}</span>
        </div>
      </button>

      {expanded && (
        <div id={`dm-character-${char.id}`} className="border-t border-border px-4 py-3 space-y-3 bg-bg-base/30">
          <DmRenameField character={char} campaignId={campaignId} />
          <div className="flex flex-wrap justify-end gap-2">
            {char.isOwn && (
              <button
                type="button"
                disabled={isPending}
                onClick={() => {
                  if (!window.confirm(t("campaign.detachOwnConfirm", { name: char.name }))) return;
                  onAction({ action: "detachOwn", characterId: char.id });
                }}
                className="inline-flex items-center rounded border border-border px-3 py-1 text-xs text-text-muted hover:text-text-base hover:border-accent-gold/40 disabled:opacity-50 pointer-coarse:min-h-11"
              >
                {t("campaign.detachOwn")}
              </button>
            )}
            <Link
              href={`/characters/${char.id}`}
              className="inline-flex items-center gap-1 rounded border border-accent-gold/40 bg-accent-gold/10 px-3 py-1 text-xs text-accent-gold hover:bg-accent-gold/20"
            >
              {t("campaign.openSheet")} →
            </Link>
          </div>
          <DmRestStealState char={char} campaignId={campaignId} onAction={onAction} isPending={isPending} />
          <DmQuickActions char={char} drafts={drafts} onAction={onAction} isPending={isPending} />

          <DmVoidControl
            level={char.data.voidCorruption}
            name={char.name}
            disabled={isPending}
            onAdjust={(delta) => onAction({ action: "setVoidCorruption", characterId: char.id, delta })}
            onRelease={() => onAction({ action: "releaseVoidCorruption", characterId: char.id })}
          />

          <DmGivenList char={char} onAction={onAction} isPending={isPending} />

          <DmGiveEquipmentForm
            onGive={(equipment) => onAction({ action: "giveEquipment", characterId: char.id, equipment })}
            isPending={isPending}
          />

          <DmOverBudget char={char} detail />
          <DmLockToggles char={char} onAction={onAction} isPending={isPending} />

          <DmBuildView char={char} onAction={onAction} isPending={isPending} />
        </div>
      )}
    </div>
  );
}

