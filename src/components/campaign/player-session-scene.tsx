"use client";

import { Users, MapPin, Swords } from "lucide-react";
import { useT } from "@/lib/i18n";
import { dispositionDot, type PlayerSessionContent } from "@/lib/session/player-card";
import { BandLabel, FactCard } from "./player-session-parts";

type SceneProps = Pick<PlayerSessionContent, "places" | "npcs" | "encounters">;

/** Tier 2 of the player's session card: places, NPCs and encounters, scannable. */
export function PlayerSessionScene({ places, npcs, encounters }: SceneProps) {
  const { t } = useT();
  return (
    <section className="px-4 py-4 border-t border-border">
      <BandLabel>{t("session.tierScene")}</BandLabel>
      <div className="flex flex-col gap-2.5">
        {places.length > 0 && (
          <FactCard icon={<MapPin size={13} />} label={t("session.places")} color="text-accent-cyan">
            {places.map((p, i) => (
              <div key={i} className="text-[13px] text-text-base">
                <span className="font-semibold">{p.name}</span>
                {p.description && <p className="text-xs text-text-muted mt-0.5 leading-snug">{p.description}</p>}
                {p.ownDescription && <p className="text-xs text-text-muted mt-0.5 leading-snug">{p.ownDescription}</p>}
              </div>
            ))}
          </FactCard>
        )}
        {npcs.length > 0 && (
          <FactCard icon={<Users size={13} />} label={t("session.npcs")} color="text-accent-blue">
            {npcs.map((n, i) => (
              <div key={i} className="flex items-start gap-2 text-[13px]">
                <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${dispositionDot(n.disposition)}`} />
                <div className="min-w-0 flex-1">
                  <span className="font-semibold text-text-base">{n.name}</span>
                  {n.role && <span className="text-[11px] text-text-faint ml-1.5">({n.role})</span>}
                  {n.description && <p className="text-xs text-text-muted mt-0.5 leading-snug">{n.description}</p>}
                </div>
                {n.disposition && (
                  <span className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[10px] text-text-muted">{n.disposition}</span>
                )}
              </div>
            ))}
          </FactCard>
        )}
        {encounters.length > 0 && (
          <FactCard icon={<Swords size={13} />} label={t("session.encounter")} color="text-accent-red">
            {encounters.map((enc, i) => (
              <div key={i} className="flex items-center gap-2 text-[13px]">
                <span className="font-semibold text-text-base">{enc.name}</span>
                {enc.location && <span className="ml-auto rounded border border-border px-1.5 py-0.5 text-[10px] text-text-faint">{enc.location}</span>}
              </div>
            ))}
          </FactCard>
        )}
      </div>
    </section>
  );
}
