"use client";

import { useT, tRace, tClass } from "@/lib/i18n";
import type { PlayerCampaignView } from "@/lib/db/queries/campaigns";

interface PlayerPartyProps {
  party: PlayerCampaignView["party"];
  myCharacter: PlayerCampaignView["myCharacter"];
}

/** The party as a player sees it: names, folk and class, and which one is theirs. */
export function PlayerParty({ party, myCharacter }: PlayerPartyProps) {
  const { t, locale } = useT();
  return (
    <section className="rounded-lg border border-border bg-bg-surface p-4 space-y-3">
      <h2 className="text-lg font-semibold text-text-base">{t("campaign.party")}</h2>
      {party.length > 0 ? (
        <div className="space-y-2">
          {party.map((member, i) => {
            const isYou = myCharacter && member.name === myCharacter.name;
            return (
              <div key={i} className="flex items-center gap-3">
                <div
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                    isYou
                      ? "bg-accent-gold/20 text-accent-gold"
                      : "bg-bg-elevated text-text-muted"
                  }`}
                >
                  {member.name.charAt(0).toUpperCase()}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-text-base font-medium">{member.name}</span>
                  {(member.race || member.class) && (
                    <span className="text-xs text-text-faint">
                      {[member.race && tRace(member.race, locale), member.class && tClass(member.class, locale)].filter(Boolean).join(" / ")}
                    </span>
                  )}
                  {isYou && (
                    <span className="rounded bg-accent-gold/20 px-1 py-0.5 text-[10px] text-accent-gold">{t("campaign.you")}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-text-faint">{t("campaign.noCharactersInCampaign")}</p>
      )}
    </section>
  );
}
