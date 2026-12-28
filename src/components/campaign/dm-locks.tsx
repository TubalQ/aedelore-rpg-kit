"use client";

import { Lock, LockOpen } from "lucide-react";
import type { CampaignCharacter } from "@/lib/db/queries/campaigns";
import { useT } from "@/lib/i18n";

interface Props {
  char: CampaignCharacter;
  onAction: (action: Record<string, unknown>, onSuccess?: () => void) => void;
  isPending: boolean;
}

/** The DM's switches for the character's locked steps. */
export function DmLockToggles({ char, onAction, isPending }: Props) {
  const { t } = useT();
  return (
    <div className="flex flex-wrap gap-2">
      <LockToggle
        label={t("raceClass.title")}
        locked={char.raceClassLocked}
        onToggle={() => onAction({ action: "setLocks", characterId: char.id, raceClassLocked: !char.raceClassLocked })}
        disabled={isPending}
      />
      <LockToggle
        label={t("progression.attributes")}
        locked={char.attributesLocked}
        onToggle={() => onAction({ action: "setLocks", characterId: char.id, attributesLocked: !char.attributesLocked })}
        disabled={isPending}
      />
      <LockToggle
        label={t("progression.abilities")}
        locked={char.abilitiesLocked}
        onToggle={() => onAction({ action: "setLocks", characterId: char.id, abilitiesLocked: !char.abilitiesLocked })}
        disabled={isPending}
      />
    </div>
  );
}

export function LockIcon({ locked, label }: { locked: boolean; label: string }) {
  const { t } = useT();
  const state = `${label}: ${locked ? t("common.lockedState") : t("common.unlockedState")}`;
  return (
    <span
      className={`inline-flex items-center justify-center w-5 h-5 rounded ${
        locked ? "bg-accent-green/15 text-accent-green" : "bg-bg-base text-text-faint"
      }`}
      title={state}
      aria-label={state}
      role="img"
    >
      {locked ? <Lock size={11} aria-hidden="true" /> : <LockOpen size={11} aria-hidden="true" />}
    </span>
  );
}

function LockToggle({ label, locked, onToggle, disabled }: { label: string; locked: boolean; onToggle: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={disabled}
      aria-pressed={locked}
      className={`rounded px-2 py-1 text-xs transition-colors pointer-coarse:min-h-11 disabled:opacity-50 ${
        locked
          ? "bg-accent-green/10 text-accent-green hover:bg-accent-green/20"
          : "bg-bg-base text-text-faint hover:bg-bg-surface"
      }`}
    >
      {locked ? <Lock size={12} aria-hidden="true" className="inline -mt-0.5" /> : <LockOpen size={12} aria-hidden="true" className="inline -mt-0.5" />} {label}
    </button>
  );
}
