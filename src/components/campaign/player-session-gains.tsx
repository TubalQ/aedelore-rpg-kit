"use client";

import { Package, Sword, Sparkles, Milestone, Clock, ChevronRight, CornerDownRight } from "lucide-react";
import { useT } from "@/lib/i18n";
import { isCommon, rarityClass, type PlayerSessionContent } from "@/lib/session/player-card";
import { equipmentTypeLabel, rarityLabel } from "@/lib/domain/equipment-labels";
import { BandLabel } from "./player-session-parts";

type GainsProps = Pick<PlayerSessionContent, "items" | "equipment" | "turningPoints" | "followUp" | "eventLog" | "hasRewards">;

/** Tier 3 of the player's session card: your finds, turning points, follow-up and the event log. */
export function PlayerSessionGains({ items, equipment, turningPoints, followUp, eventLog, hasRewards }: GainsProps) {
  const { t } = useT();
  return (
    <section className="px-4 py-4 border-t border-border">
      {hasRewards && (
        <>
          <BandLabel>{t("session.tierGains")}</BandLabel>
          <div className="flex flex-col gap-1.5">
            {items.map((it, i) => (
              <div key={`i${i}`} className="flex items-center gap-2.5 rounded-md border border-border bg-bg-base px-2.5 py-2">
                <Sparkles size={16} className="shrink-0 text-accent-gold-dim" />
                <span className="font-semibold text-[13.5px] text-text-base">{it.name}</span>
                {it.givenTo.length > 0 && (
                  <span className="ml-auto flex items-center gap-1 rounded-full border border-accent-green/30 bg-accent-green/10 px-2 py-0.5 text-[11px] font-semibold text-accent-green">
                    <CornerDownRight size={11} />{it.givenTo.join(", ")}
                  </span>
                )}
              </div>
            ))}
            {equipment.map((eq, i) => (
              <div key={`e${i}`} className="flex items-center gap-2.5 rounded-md border border-border bg-bg-base px-2.5 py-2">
                {eq.type === "weapon" ? <Sword size={16} className="shrink-0 text-accent-gold-dim" /> : <Package size={16} className="shrink-0 text-accent-gold-dim" />}
                <span className={`font-semibold text-[13.5px] ${rarityClass(eq.rarity)}`}>{eq.name}</span>
                {!isCommon(eq.rarity) && <span className="text-[11px] text-text-faint">{rarityLabel(eq.rarity, t)}</span>}
                {eq.type && <span className="ml-auto text-[11px] text-text-faint">{equipmentTypeLabel(eq.type, t)}</span>}
              </div>
            ))}
          </div>
        </>
      )}

      {turningPoints.length > 0 && (
        <>
          <BandLabel className={hasRewards ? "mt-4" : ""}>{t("session.turningPoints")}</BandLabel>
          <div className="space-y-2">
            {turningPoints.map((tp, i) => (
              <div key={i} className="relative pl-5">
                <Milestone size={12} className="absolute left-0 top-1 text-accent-gold" />
                <p className="font-display text-[15px] leading-snug text-text-base">{tp.description}</p>
                {tp.consequence && <p className="text-xs text-text-muted mt-0.5">{tp.consequence}</p>}
              </div>
            ))}
          </div>
        </>
      )}

      {followUp && (
        <div className="mt-3 rounded-md border border-accent-purple/25 bg-accent-purple/[0.07] px-3 py-2.5">
          <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-accent-purple mb-0.5">{t("session.followUp")}</div>
          <p className="text-[12.5px] text-text-muted whitespace-pre-wrap">{followUp}</p>
        </div>
      )}

      {eventLog.length > 0 && (
        <details className="mt-3 group">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-[10px] font-bold uppercase tracking-[0.14em] text-accent-green [&::-webkit-details-marker]:hidden">
            <Clock size={12} />
            {t("session.events")}
            <ChevronRight size={12} className="ml-auto text-text-faint transition-transform group-open:rotate-90" />
          </summary>
          <div className="mt-1.5 space-y-1">
            {eventLog.map((evt, i) => (
              <div key={i} className="flex gap-2.5 text-xs text-text-muted">
                <span className="shrink-0 font-mono tabular-nums text-[11px] text-text-faint">{evt.timestamp}</span>
                <span>{evt.text}</span>
              </div>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
