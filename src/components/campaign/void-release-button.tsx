"use client";

import { useT } from "@/lib/i18n";
import { clampVoidCorruption, getVoidStages } from "@/lib/domain/void-corruption";

interface VoidReleaseButtonProps {
  /** The stored step (CharacterData.voidCorruption). */
  level: number;
  disabled: boolean;
  /** Sends the DM endpoint's releaseVoidCorruption, after the DM confirmed. */
  onRelease: () => void;
  /** The character's name in the label and the question, where several characters are listed. */
  name?: string;
  /** A short button the height of the play view's step buttons, with a visible word (no icon to mistake for undo). */
  compact?: boolean;
}

// The DM releases a character from the Void: the step back to 0, from any
// stage, also the one where the DM takes over (lowering step by step stops
// there). The DM confirms first. Nothing at step 0 or in a system without
// stages. Used on the sheet, in the DM panel and in the party panel in play.
export function VoidReleaseButton({ level, disabled, onRelease, name, compact = false }: VoidReleaseButtonProps) {
  const { t } = useT();
  const stages = getVoidStages();
  if (clampVoidCorruption(level, stages) === 0) return null;
  const label = name ? t("void.releaseFor", { name }) : t("void.release");
  const release = (): void => {
    if (!window.confirm(name ? t("void.releaseConfirmFor", { name }) : t("void.releaseConfirm"))) return;
    onRelease();
  };

  if (compact) {
    return (
      <button
        type="button"
        className="flex h-9 min-w-9 items-center justify-center rounded-lg border border-border px-2 text-xs text-accent-purple hover:bg-accent-purple/10 disabled:opacity-40"
        aria-label={label}
        title={label}
        disabled={disabled}
        onClick={release}
      >
        {t("void.releaseShort")}
      </button>
    );
  }
  return (
    <button
      type="button"
      className="rounded border border-accent-purple/40 px-3 py-1.5 text-xs text-accent-purple hover:bg-accent-purple/10 disabled:opacity-50 pointer-coarse:min-h-11"
      aria-label={name ? label : undefined}
      disabled={disabled}
      onClick={release}
    >
      {t("void.release")}
    </button>
  );
}
