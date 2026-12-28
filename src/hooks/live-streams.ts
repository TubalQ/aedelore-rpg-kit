"use client";

import { useSyncExternalStore } from "react";

// Campaigns whose live stream (useCampaignLive) has stayed open long enough
// to count as healthy, and is still open. Their queries need no steady poll:
// the stream refetches what changes, and the polls are the fallback for a
// stream that is down (livePollMs).
const liveCampaigns = new Set<number>();
const liveListeners = new Set<() => void>();
let liveVersion = 0;

/** Called by useCampaignLive when a campaign's stream turns healthy or drops. */
export function setLive(campaignId: number, live: boolean): void {
  if (liveCampaigns.has(campaignId) === live) return;
  if (live) liveCampaigns.add(campaignId);
  else liveCampaigns.delete(campaignId);
  liveVersion += 1;
  for (const listener of liveListeners) listener();
}

/**
 * How often a query polls while its campaign's stream is healthy: a safety
 * net only. It bounds what the stream can miss while it still counts as
 * healthy: notifications sent while the server's LISTEN connection
 * reconnects, and a connection that died without an error (a mobile
 * network switch), which the page notices only minutes later.
 */
export const LIVE_SAFETY_POLL_MS = 60_000;

/**
 * The poll interval for a query that shows this campaign: the slow safety
 * net while its stream is healthy, otherwise `fallbackMs`. No campaign (a
 * sheet outside one), or a campaign nobody follows here: `fallbackMs`.
 */
export function livePollMs(campaignId: number | null | undefined, fallbackMs: number): number {
  return campaignId && liveCampaigns.has(campaignId) ? LIVE_SAFETY_POLL_MS : fallbackMs;
}

const subscribeLive = (listener: () => void): (() => void) => {
  liveListeners.add(listener);
  return () => {
    liveListeners.delete(listener);
  };
};

/**
 * Re-renders the caller when a stream turns healthy or drops, so that a
 * refetchInterval computed with livePollMs is computed again then (a
 * function interval is otherwise only asked after a fetch, up to
 * LIVE_SAFETY_POLL_MS later). The value is only a version.
 */
export function useLiveStreams(): number {
  return useSyncExternalStore(subscribeLive, () => liveVersion, () => 0);
}
