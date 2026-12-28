"use client";

import { useState } from "react";
import { Users, MapPin, Package, BookOpen, ChevronRight } from "lucide-react";
import { useT } from "@/lib/i18n";
import { loadErrorMessage } from "@/lib/api/error-message";
import type { PlayerSessionEntry } from "@/lib/db/queries/campaigns";
import { usePlayerSessionContent } from "@/hooks/usePlayerSessionContent";
import { RefreshFailed } from "@/components/ui/refresh-failed";
import { PlayerSessionStory } from "./player-session-story";
import { PlayerSessionScene } from "./player-session-scene";
import { PlayerSessionGains } from "./player-session-gains";

interface PlayerSessionCardProps {
  campaignId: number;
  session: PlayerSessionEntry;
}

export function PlayerSessionCard({ campaignId, session }: PlayerSessionCardProps) {
  const { t } = useT();
  const [expanded, setExpanded] = useState(false);
  const { shows } = session;

  return (
    <div className="rounded-lg border border-border bg-bg-surface overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between gap-2 px-4 py-3 text-left hover:bg-bg-base/50 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-display font-bold text-text-base">#{session.sessionNumber}</span>
          {session.title && <span className="font-display text-text-muted truncate">{session.title}</span>}
          {session.date && <span className="text-xs text-text-faint shrink-0">{session.date}</span>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {session.status === "locked" && (
            <span className="rounded bg-accent-gold/20 px-1.5 py-0.5 text-[10px] text-accent-gold">{t("common.done")}</span>
          )}
          <div className="flex items-center gap-1 text-text-faint">
            {shows.readAloud && <span aria-label={t("session.readAloud")}><BookOpen size={12} /></span>}
            {shows.places && <span aria-label={t("session.places")}><MapPin size={12} /></span>}
            {shows.npcs && <span aria-label={t("session.npcs")}><Users size={12} /></span>}
            {shows.rewards && <span aria-label={t("session.tierGains")}><Package size={12} /></span>}
          </div>
          <ChevronRight size={14} className={`text-text-faint transition-transform ${expanded ? "rotate-90" : ""}`} />
        </div>
      </button>

      {expanded && <PlayerSessionBody campaignId={campaignId} session={session} />}
    </div>
  );
}

/** The open card: its three tiers, once the session's content is there. */
function PlayerSessionBody({ campaignId, session }: PlayerSessionCardProps) {
  const { t } = useT();
  const { content: c, isLoading, error } = usePlayerSessionContent(campaignId, session);

  if (!c) {
    return (
      <p className={`px-4 pb-3 text-sm ${isLoading ? "text-text-faint" : "text-accent-red"}`}>
        {isLoading ? t("common.loading") : loadErrorMessage(error, "session.loadError", "apiError.sessionNotShown")}
      </p>
    );
  }
  return (
    <div>
      {error && (
        <div className="px-4 pb-2">
          <RefreshFailed error={error} />
        </div>
      )}

      {/* Tier 1 – the story you read */}
      {c.hasStory && <PlayerSessionStory summary={c.summary} readAloud={c.readAloud} hook={c.hook} prolog={c.prolog} />}

      {/* Tier 2 – the scene, scannable */}
      {c.hasScene && <PlayerSessionScene places={c.places} npcs={c.npcs} encounters={c.encounters} />}

      {/* Tier 3 – your finds + the record */}
      {c.hasGains && (
        <PlayerSessionGains
          items={c.items}
          equipment={c.equipment}
          turningPoints={c.turningPoints}
          followUp={c.followUp}
          eventLog={c.eventLog}
          hasRewards={c.hasRewards}
        />
      )}
    </div>
  );
}
