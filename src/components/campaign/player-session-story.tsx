"use client";

import { useT } from "@/lib/i18n";
import type { PlayerSessionContent } from "@/lib/session/player-card";
import { BandLabel } from "./player-session-parts";

type StoryProps = Pick<PlayerSessionContent, "summary" | "readAloud" | "hook" | "prolog">;

/** Tier 1 of the player's session card: the recap, the read-aloud texts, hook and prologue. */
export function PlayerSessionStory({ summary, readAloud, hook, prolog }: StoryProps) {
  const { t } = useT();
  return (
    <section className="px-4 py-4">
      <BandLabel>{t("session.tierStory")}</BandLabel>
      {summary && (
        <div className="mb-3 border-l-[3px] border-l-accent-gold-dim pl-3">
          <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-accent-gold mb-1">{t("session.recap")}</div>
          <p className="font-display text-[15px] leading-relaxed text-text-muted whitespace-pre-wrap">{summary}</p>
        </div>
      )}
      {/* A dark box on every palette, so its text has fixed light colours too (text-base was dark on a light palette). */}
      {(readAloud.length > 0 || hook || prolog) && (
      <div className="rounded-lg border border-[#2b2411] border-l-[3px] border-l-accent-gold bg-[linear-gradient(160deg,#17140d,#0d0b07)] px-4 py-4">
        {readAloud.map((ra, i) => (
          <div key={i} className={i > 0 ? "mt-3 pt-3 border-t border-[#241d0f]" : ""}>
            {i === 0 && (
              <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-accent-gold-dim mb-1.5">
                {t("session.readCue")}
              </div>
            )}
            {ra.title && <p className="font-display text-sm font-semibold text-[#ece4d0] mb-0.5">{ra.title}</p>}
            <p className="font-display text-[17px] leading-[1.62] text-[#ece4d0] whitespace-pre-wrap">
              {i === 0 && ra.text ? (
                <>
                  <span className="float-left font-display font-bold text-accent-gold text-[44px] leading-[0.82] pr-2 pt-1">
                    {ra.text.charAt(0)}
                  </span>
                  {ra.text.slice(1)}
                </>
              ) : (
                ra.text
              )}
            </p>
          </div>
        ))}
        {(hook || prolog) && (
          <div className={readAloud.length > 0 ? "mt-3 pt-3 border-t border-[#241d0f] space-y-2.5" : "space-y-2.5"}>
            {hook && (
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-accent-gold-dim mb-0.5">{t("session.hook")}</div>
                <p className="text-[13px] text-[#b8ae96] whitespace-pre-wrap">{hook}</p>
              </div>
            )}
            {prolog && (
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-accent-gold-dim mb-0.5">{t("session.prologue")}</div>
                <p className="text-[13px] text-[#b8ae96] whitespace-pre-wrap">{prolog}</p>
              </div>
            )}
          </div>
        )}
      </div>
      )}
    </section>
  );
}
