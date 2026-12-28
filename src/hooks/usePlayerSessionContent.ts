"use client";

import { useEffect, useRef } from "react";
import { usePlayerCampaignViewStamp, usePlayerSessionView } from "@/hooks/useCampaigns";
import type { PlayerSessionEntry } from "@/lib/db/queries/campaigns";
import { playerSessionContent, type PlayerSessionContent } from "@/lib/session/player-card";

/**
 * An open session card's content: a started session's comes with the
 * player view, a locked one's is read now, the first time its card is opened,
 * and again each time the player view has been read again while the
 * card is open. The card exists only for a session in the view, so a session
 * that left it is not read.
 */
export function usePlayerSessionContent(
  campaignId: number,
  session: PlayerSessionEntry,
): { content: PlayerSessionContent | null; isLoading: boolean; error: Error | null } {
  const needsDetail = session.data === null;
  const detail = usePlayerSessionView(campaignId, session.id, needsDetail);
  const viewStamp = usePlayerCampaignViewStamp(campaignId);
  const seenStamp = useRef(viewStamp);
  const { refetch, isFetched } = detail;
  useEffect(() => {
    if (viewStamp === seenStamp.current) return;
    seenStamp.current = viewStamp;
    if (needsDetail && isFetched) void refetch();
  }, [viewStamp, needsDetail, isFetched, refetch]);
  const data = session.data ?? detail.data?.data ?? null;
  return {
    content: data ? playerSessionContent(data) : null,
    isLoading: data === null && detail.isLoading,
    error: session.data ? null : detail.error,
  };
}
