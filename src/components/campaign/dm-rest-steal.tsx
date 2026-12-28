"use client";

import { useState } from "react";
import { Moon } from "lucide-react";
import { useDmCharacterControl } from "@/hooks/useCampaigns";
import type { CampaignCharacter } from "@/lib/db/queries/campaigns";
import { getRules } from "@/lib/domain/rules";
import { bagOpenMinutes, stealSpentAt } from "@/lib/domain/steal";
import { useStealClock } from "@/hooks/useStealClock";
import { useToastStore } from "@/stores/toast-store";
import { useT } from "@/lib/i18n";

// The DM's side of the long rest and of stealing: release the long
// rest for the whole campaign, and per character whether it has it and
// whether its steal try is spent, with a reset.

/** "Release long rest": each character of the campaign may take one. Only where the rules make the DM release it. */
export function DmReleaseLongRest({ campaignId }: { campaignId: number }) {
  const { t } = useT();
  const control = useDmCharacterControl(campaignId);
  const addToast = useToastStore((s) => s.addToast);
  const [busy, setBusy] = useState(false);
  if (getRules().rest?.dmReleasesLong !== true) return null;

  function release(): void {
    if (!window.confirm(t("campaign.releaseLongRestConfirm"))) return;
    setBusy(true);
    control.mutateAsync({ action: "releaseLongRest" }).then(
      (res) => {
        setBusy(false);
        const released = typeof res === "object" && res !== null && "released" in res ? Number(res.released) : 0;
        addToast(t(released === 1 ? "campaign.releasedLongRestOne" : "campaign.releasedLongRest", { count: released }), "success");
      },
      // The mutation cache toasts the error.
      () => setBusy(false),
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-text-muted">{t("campaign.releaseLongRestHint")}</p>
      <button
        type="button"
        onClick={release}
        disabled={busy}
        className="inline-flex min-h-9 items-center gap-1.5 rounded border border-accent-gold/40 bg-accent-gold/10 px-3 text-xs text-accent-gold hover:bg-accent-gold/20 disabled:opacity-50"
      >
        <Moon size={12} aria-hidden="true" />
        {t("campaign.releaseLongRest")}
      </button>
    </div>
  );
}

/** A character row's state: long rest released, steal try spent (with a reset). */
export function DmRestStealState({
  char,
  campaignId,
  onAction,
  isPending,
}: {
  char: CampaignCharacter;
  campaignId: number;
  onAction: (action: Record<string, unknown>) => void;
  isPending: boolean;
}) {
  const { t } = useT();
  const rules = getRules();
  const released = rules.rest?.dmReleasesLong === true && char.data.longRestReleasedIn === campaignId;
  // Spent, or a bag still open: the DM can give the try back either way (an
  // open bag whose owner has left the campaign is no use to the thief).
  const stealing = rules.steal ? char.data.stealing : null;
  // A bag whose time ran out shows as spent, whether or not it is written so.
  const minutes = bagOpenMinutes(rules.steal);
  const now = useStealClock(stealing, minutes);
  const spent = stealSpentAt(stealing, minutes, now);
  if (!released && !stealing) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {released && <span className="rounded border border-accent-green/40 px-2 py-0.5 text-accent-green">{t("campaign.longRestReady")}</span>}
      {stealing && (
        <>
          <span className="rounded border border-border px-2 py-0.5 text-text-muted">{t(spent ? "campaign.stealSpent" : "campaign.stealBagOpen")}</span>
          <button
            type="button"
            disabled={isPending}
            onClick={() => onAction({ action: "resetSteal", characterId: char.id })}
            className="rounded border border-border px-2 py-0.5 text-text-muted hover:border-accent-gold/40 hover:text-text-base disabled:opacity-50 pointer-coarse:min-h-11"
          >
            {t("campaign.resetSteal")}
          </button>
        </>
      )}
    </div>
  );
}

