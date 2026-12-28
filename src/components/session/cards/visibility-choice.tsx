"use client";

import { useState } from "react";
import { useT, type TranslationKey } from "@/lib/i18n";
import type { CharacterRef } from "@/lib/schemas/session";
import { holdsIt, type Holders } from "@/lib/session/give";
import {
  VISIBILITY_MODES,
  namesOutside,
  seesIt,
  shownTo,
  toChosen,
  toDmOnly,
  toEveryone,
  visibilityMode,
  withCharacter,
  withoutName,
  type Visibility,
  type VisibilityMode,
} from "@/lib/session/visibility";
import { cn } from "@/lib/utils/cn";

const MODE_LABEL_KEYS: Record<VisibilityMode, TranslationKey> = {
  all: "visibility.everyone",
  dm: "visibility.dmOnly",
  chosen: "visibility.chosen",
};

const CHANGE: Record<VisibilityMode, (v: Visibility, roster: readonly CharacterRef[]) => Visibility> = { all: toEveryone, dm: toDmOnly, chosen: toChosen };

interface VisibilityChoiceProps {
  value: Visibility;
  /** The campaign's characters, offered when the DM chooses characters. */
  roster: readonly CharacterRef[];
  /** Who holds the card's item: they see it whoever it is shared with. */
  holders?: Holders;
  disabled: boolean;
  onChange: (next: Visibility) => void;
  /** After Everyone or DM only is picked (a dialog closes then). */
  onPicked?: () => void;
}

const row = "flex min-h-11 items-center gap-3 rounded-lg border border-border px-3 text-sm";
const box = "h-4 w-4 accent-[var(--color-accent-gold)]";

/** Who sees a session entry: everyone, the DM only, or chosen characters ticked from the campaign's characters. */
export function VisibilityChoice({ value, roster, holders, disabled, onChange, onPicked }: VisibilityChoiceProps) {
  const { t } = useT();
  const mode = visibilityMode(value.visibleTo);
  // Chosen with nobody ticked is stored as hidden from every player, so the
  // list stays open while the DM is choosing, until they pick something else.
  const [choosing, setChoosing] = useState(mode === "chosen");
  const shown: VisibilityMode = mode === "dm" && choosing ? "chosen" : mode;
  const change = (next: Visibility): void => {
    if (next !== value) onChange(next);
  };
  const tick = (next: Visibility): void => {
    setChoosing(true);
    change(next);
  };

  function pick(m: VisibilityMode): void {
    setChoosing(m === "chosen");
    change(CHANGE[m](value, roster));
    if (m !== "chosen") onPicked?.();
  }

  const outside = namesOutside(value, roster);
  const nobody = shownTo(value, holders?.givenTo).length === 0;

  return (
    <div className="flex flex-col gap-2 text-sm">
      <div role="group" aria-label={t("visibility.title")} className="flex gap-1 rounded-lg border border-border bg-bg-base p-1">
        {VISIBILITY_MODES.map((m) => (
          <button key={m} type="button" aria-pressed={shown === m} disabled={disabled} onClick={() => pick(m)}
            className={cn("min-h-10 flex-1 rounded-md px-2 disabled:opacity-50", shown === m ? "bg-bg-elevated font-medium text-text-base" : "text-text-muted hover:text-text-base")}>
            {t(MODE_LABEL_KEYS[m])}
          </button>
        ))}
      </div>
      {shown === "chosen" && (
        <>
          <ul className="flex flex-col gap-1.5" aria-label={t("visibility.chosen")}>
            {roster.map((c) => {
              const holds = holders ? holdsIt(holders, c) : false;
              return (
                <li key={c.id}>
                  <label className={cn(row, holds ? "text-text-faint" : "cursor-pointer text-text-base hover:border-border-hover")}>
                    <input type="checkbox" className={box} checked={holds || seesIt(value, c)} disabled={disabled || holds}
                      onChange={(e) => tick(withCharacter(value, c, e.target.checked))} />
                    <span className="min-w-0 flex-1 truncate">{c.name}</span>
                    {holds && <span className="text-xs">{t("play.hasIt")}</span>}
                  </label>
                </li>
              );
            })}
            {outside.map((name) => (
              <li key={`name:${name}`}>
                <label className={cn(row, "cursor-pointer text-text-base hover:border-border-hover")}>
                  <input type="checkbox" className={box} checked disabled={disabled} onChange={() => tick(withoutName(value, name))} />
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  <span className="text-xs text-text-faint">{t("visibility.notInCampaign")}</span>
                </label>
              </li>
            ))}
          </ul>
          {roster.length === 0 && outside.length === 0 && <p className="text-xs text-text-faint">{t("play.noCharacters")}</p>}
          {nobody && roster.length > 0 && <p className="text-xs text-text-faint">{t("visibility.noneChosen")}</p>}
        </>
      )}
    </div>
  );
}
