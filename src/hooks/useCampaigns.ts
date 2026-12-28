"use client";

import { matchQuery, useQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { TRASH_KEY, useUndoableTrash } from "@/hooks/useTrash";
import { expectGone, settleGone } from "@/hooks/useCampaignLive";
import { stashKey } from "@/hooks/useStash";
import { api } from "@/lib/api/client";
import type {
  CreateCampaignInput,
  UpdateCampaignInput,
  JoinCampaignInput,
  CampaignWithCounts,
  CampaignPlayer,
  CampaignRow,
  ShareCodeAction,
} from "@/lib/schemas/campaign";
import type { CampaignCharacter, ExcludedPlayer, PlayerCampaignSummaryView, PlayerSessionView } from "@/lib/db/queries/campaigns";
import { ApiError } from "@/lib/api/client";
import { livePollMs, useLiveStreams } from "@/hooks/live-streams";

export const CAMPAIGNS_KEY = ["campaigns"] as const;

function campaignKey(id: number) {
  return ["campaigns", id] as const;
}

function excludedPlayersKey(id: number) {
  return ["campaigns", id, "excluded"] as const;
}

function campaignPlayersKey(id: number) {
  return ["campaigns", id, "players"] as const;
}

function campaignCharactersKey(id: number) {
  return ["campaigns", id, "characters"] as const;
}

export function useCampaigns() {
  return useQuery({
    queryKey: CAMPAIGNS_KEY,
    queryFn: () => api<CampaignWithCounts[]>("/api/campaigns"),
  });
}

export function useCampaign(id: number) {
  return useQuery({
    queryKey: campaignKey(id),
    queryFn: () => api<CampaignRow>(`/api/campaigns/${id}`),
    enabled: id > 0,
    retry: (count, error) => {
      if (error instanceof ApiError && error.status === 404) return false;
      return count < 3;
    },
  });
}

export function useCreateCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCampaignInput) =>
      api<CampaignRow>("/api/campaigns", {
        method: "POST",
        body: input,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: CAMPAIGNS_KEY });
    },
  });
}

export function useUpdateCampaign(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateCampaignInput) =>
      api<CampaignRow>(`/api/campaigns/${id}`, {
        method: "PUT",
        body: input,
      }),
    onSuccess: (data) => {
      qc.setQueryData(campaignKey(id), data);
      qc.invalidateQueries({ queryKey: CAMPAIGNS_KEY, exact: true });
    },
  });
}

/**
 * Takes a deleted campaign out of the cache without asking the server about
 * it again. While its page is still on screen (on the way to the list), its
 * queries and the list are left as they are: a query removed while shown is
 * built again at the next render and fetched, and a list without the campaign
 * turned the page into the player view, which asked too. Each was a 404 in
 * the console. Once nothing shows the campaign, its queries go, its row
 * leaves the list, and the list is fetched again.
 */
function forgetDeletedCampaign(qc: QueryClient, id: number): void {
  const cache = qc.getQueryCache();
  const subtree = { queryKey: campaignKey(id) };
  const shown = (): boolean => cache.findAll(subtree).some((q) => q.getObserversCount() > 0);
  const forget = (): void => {
    qc.removeQueries(subtree);
    qc.setQueryData<CampaignWithCounts[]>(CAMPAIGNS_KEY, (list) => list?.filter((c) => c.id !== id));
    void qc.invalidateQueries({ queryKey: CAMPAIGNS_KEY, exact: true }, { cancelRefetch: false });
  };
  void qc.cancelQueries(subtree);
  if (!shown()) {
    forget();
    return;
  }
  const unsubscribe = cache.subscribe((event) => {
    if (event.type !== "observerRemoved" || !matchQuery(subtree, event.query) || shown()) return;
    unsubscribe();
    forget();
  });
}

export function useDeleteCampaign() {
  const qc = useQueryClient();
  const notifyTrash = useUndoableTrash();
  return useMutation({
    mutationFn: (id: number) =>
      api<{ success: boolean }>(`/api/campaigns/${id}`, {
        method: "DELETE",
      }),
    // The live stream says "gone" as soon as the campaign is in the trash.
    onMutate: (id) => expectGone(id),
    onError: (_err, id) => settleGone(id, false),
    onSuccess: (_data, id) => {
      settleGone(id, true);
      forgetDeletedCampaign(qc, id);
      qc.invalidateQueries({ queryKey: TRASH_KEY });
      notifyTrash("campaigns", id);
    },
  });
}

export function useGenerateShareCode(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<{ shareCode: string }>(`/api/campaigns/${id}/share`, {
        method: "POST",
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: campaignKey(id) });
    },
  });
}

/** "New code" (rotate) and "Close invitations" (close): everyone in the campaign stays. */
export function useChangeShareCode(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (action: ShareCodeAction) =>
      api<{ shareCode: string | null }>(`/api/campaigns/${id}/share`, {
        method: "PATCH",
        body: { action },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: campaignKey(id) });
      // The campaign card says whether an invitation is open.
      qc.invalidateQueries({ queryKey: CAMPAIGNS_KEY, exact: true });
    },
  });
}

export function useJoinCampaign(options: { handlesErrors?: boolean } = {}) {
  const qc = useQueryClient();
  return useMutation({
    meta: { handlesErrors: options.handlesErrors },
    mutationFn: (input: JoinCampaignInput) =>
      api<{ campaignId: number; campaignName: string }>("/api/campaigns/join", {
        method: "POST",
        body: input,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: CAMPAIGNS_KEY });
      // The attached character now belongs to the campaign.
      qc.invalidateQueries({ queryKey: ["characters"] });
    },
  });
}

export function useLeaveCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (campaignId: number) =>
      api<{ success: boolean }>(`/api/campaigns/${campaignId}/leave`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      // Only the list: refetching this campaign's own queries, still on screen
      // until the page moves on, gave two 404s now that the player is out.
      qc.invalidateQueries({ queryKey: CAMPAIGNS_KEY, exact: true });
      qc.invalidateQueries({ queryKey: ["characters"] });
    },
  });
}

export function useCampaignPlayers(id: number) {
  useLiveStreams();
  return useQuery({
    queryKey: campaignPlayersKey(id),
    queryFn: () => api<CampaignPlayer[]>(`/api/campaigns/${id}/players`),
    // The DM's page shows players joining without a reload (live play test);
    // the same 30 s as the other campaign views while the stream is down,
    // slower while it is healthy (livePollMs).
    refetchInterval: () => livePollMs(id, 30_000),
    enabled: id > 0,
  });
}

/** Remove a player; with `newCode` the campaign also gets a new code in the same step. */
export function useRemovePlayer(campaignId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ playerId, newCode }: { playerId: string; newCode: boolean }) =>
      api<{ success: boolean }>(`/api/campaigns/${campaignId}/players/${playerId}${newCode ? "?newCode=1" : ""}`, {
        method: "DELETE",
      }),
    onSuccess: (_data, { newCode }) => {
      qc.invalidateQueries({ queryKey: campaignPlayersKey(campaignId) });
      qc.invalidateQueries({ queryKey: excludedPlayersKey(campaignId) });
      qc.invalidateQueries({ queryKey: campaignCharactersKey(campaignId) });
      if (newCode) qc.invalidateQueries({ queryKey: campaignKey(campaignId), exact: true });
    },
  });
}

/** Players the DM removed and excluded. Dates come back as ISO strings. */
export function useExcludedPlayers(campaignId: number) {
  return useQuery({
    queryKey: excludedPlayersKey(campaignId),
    queryFn: () => api<(Omit<ExcludedPlayer, "bannedAt"> & { bannedAt: string })[]>(`/api/campaigns/${campaignId}/excluded`),
    enabled: campaignId > 0,
  });
}

export function useLiftExclusion(campaignId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (playerId: string) =>
      api<{ success: boolean }>(`/api/campaigns/${campaignId}/excluded/${playerId}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: excludedPlayersKey(campaignId) });
    },
  });
}

export function useCampaignCharacters(campaignId: number) {
  useLiveStreams();
  return useQuery({
    queryKey: campaignCharactersKey(campaignId),
    queryFn: () => api<CampaignCharacter[]>(`/api/campaigns/${campaignId}/characters`),
    enabled: campaignId > 0,
    // During play the DM watches the party's HP/XP/locks change: poll like the
    // player view does (paused automatically while the tab is hidden), or
    // slower while the stream is healthy (livePollMs).
    refetchInterval: () => livePollMs(campaignId, 30_000),
  });
}

// Removed from the campaign (404): stop asking, the page says so.
const retryUnlessGone = (count: number, error: Error): boolean => !(error instanceof ApiError && error.status === 404) && count < 1;
const pollUnlessGone = (campaignId: number) => (query: { state: { error: Error | null } }): number | false =>
  query.state.error instanceof ApiError && query.state.error.status === 404 ? false : livePollMs(campaignId, 30_000);

const playerCampaignViewQuery = (campaignId: number) => ({
  queryKey: ["campaigns", campaignId, "player-view"] as const,
  queryFn: () => api<PlayerCampaignSummaryView>(`/api/campaigns/${campaignId}/player-view?view=summary`),
});

/** The player's view of a campaign, with the locked sessions as list entries. */
export function usePlayerCampaignView(campaignId: number) {
  useLiveStreams();
  return useQuery({
    ...playerCampaignViewQuery(campaignId),
    enabled: campaignId > 0,
    retry: retryUnlessGone,
    refetchInterval: pollUnlessGone(campaignId),
  });
}

/** When the player view was last read, from the cache only: this never asks the server. */
export function usePlayerCampaignViewStamp(campaignId: number): number {
  return useQuery({ ...playerCampaignViewQuery(campaignId), enabled: false }).dataUpdatedAt;
}

/**
 * One session's content as the player is shown it, read while its card is
 * open. Outside the player view's key: it is read again after the player view
 * has been, and only while the session is still in it (usePlayerSessionContent).
 * A session that has left the view, for example one unlocked while a newer
 * one is open, is then never asked for.
 */
export function usePlayerSessionView(campaignId: number, sessionId: number, enabled: boolean) {
  return useQuery({
    queryKey: ["campaigns", campaignId, "player-session", sessionId] as const,
    queryFn: () => api<PlayerSessionView>(`/api/campaigns/${campaignId}/player-view/sessions/${sessionId}`),
    enabled: enabled && campaignId > 0 && sessionId > 0,
    retry: retryUnlessGone,
  });
}

// Attach one of the player's own characters to a campaign they already joined
// (e.g. they joined without a character, or created one afterwards).
export function useAttachCharacter(campaignId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (characterId: number) =>
      api<Record<string, unknown>>(`/api/characters/${characterId}`, {
        method: "PUT",
        body: { campaignId },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["campaigns", campaignId, "player-view"] });
      qc.invalidateQueries({ queryKey: campaignCharactersKey(campaignId) });
      qc.invalidateQueries({ queryKey: ["characters"] });
    },
  });
}

export type DmCharacterControl = ReturnType<typeof useDmCharacterControl>;

/**
 * Runs one DM control action with callbacks that belong to this call.
 * `mutate` keeps only the latest call's callbacks, so two quick hand-outs lost
 * the first one's card update. A failure is shown by the
 * MutationCache toast; `onError` is for what the caller does on top of it.
 */
export function runDmControl(
  control: DmCharacterControl,
  input: Record<string, unknown>,
  handlers: { onSuccess?: () => void; onError?: (err: Error) => void } = {},
): void {
  control.mutateAsync(input).then(
    () => handlers.onSuccess?.(),
    (err: Error) => handlers.onError?.(err),
  );
}

export function useDmCharacterControl(campaignId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Record<string, unknown>) =>
      api<unknown>(`/api/campaigns/${campaignId}/characters/control`, {
        method: "POST",
        body: input,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: campaignCharactersKey(campaignId) });
      // DM actions (XP/items/equipment/HP/locks) change what the player sees.
      qc.invalidateQueries({ queryKey: ["campaigns", campaignId, "player-view"] });
      qc.invalidateQueries({ queryKey: ["characters"] });
      // Giving and taking back change who holds a stash entry.
      qc.invalidateQueries({ queryKey: stashKey(campaignId) });
    },
  });
}
