"use client";

import { useState } from "react";
import { Hand } from "lucide-react";
import type { CharacterData } from "@/lib/schemas/character";
import { getRules } from "@/lib/domain/rules";
import { bagOpenMinutes, canSteal, stealRules, stealSpentAt } from "@/lib/domain/steal";
import { useStealClock } from "@/hooks/useStealClock";
import { useT } from "@/lib/i18n";
import { StealDialog } from "./steal-dialog";

interface TopBandStealProps {
  characterId: number;
  data: CharacterData;
  /** The character is in a campaign and the viewer is its owner (the campaign's DM on a player's sheet is not). */
  canUse: boolean;
  flush: () => Promise<boolean>;
}

/**
 * The band's "Steal from your companions" button, under the rest
 * buttons: for the owner of a character in a campaign with the skill the
 * game's steal rules name. A spent try (also a bag whose time ran out)
 * shows on the button until the next long rest; a game without steal rules
 * has no button.
 */
export function TopBandSteal({ characterId, data, canUse, flush }: TopBandStealProps) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const steal = stealRules(getRules());
  // A bag whose time ran out shows as spent, whether or not it is written so.
  const minutes = bagOpenMinutes(steal);
  const now = useStealClock(data.stealing, minutes);
  if (!steal || !canUse || !canSteal(data, steal)) return null;
  const spent = stealSpentAt(data.stealing, minutes, now);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-8 w-full flex-col items-center justify-center border border-border px-2 py-1 text-xs uppercase tracking-[0.15em] text-text-muted hover:border-[color:var(--cs-gold-rule)] hover:text-[color:var(--cs-gold-bright)] pointer-coarse:min-h-11"
        style={{ fontFamily: "var(--font-heading)" }}
      >
        <span className="inline-flex items-center gap-1.5">
          <Hand size={12} aria-hidden="true" />
          {t("steal.button")}
        </span>
        {spent && <span className="text-[10px] normal-case tracking-normal text-text-faint">{t("steal.used")}</span>}
      </button>
      {open && <StealDialog characterId={characterId} flush={flush} onClose={() => setOpen(false)} />}
    </>
  );
}
