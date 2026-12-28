"use client";

import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { stashPlaceOptions, type StashPlaceOption } from "@/lib/stash/pick";
import { api } from "@/lib/api/client";
import type { PlaceStashEntryInput, StashContent, StashEntry } from "@/lib/schemas/stash";
import type { StashShop, StashShopInput } from "@/lib/schemas/shop";
import { shopKey } from "@/hooks/useShop";

export const stashKey = (campaignId: number) => ["campaigns", campaignId, "stash"] as const;

export function useStash(campaignId: number) {
  return useQuery({
    queryKey: stashKey(campaignId),
    queryFn: () => api<StashEntry[]>(`/api/campaigns/${campaignId}/stash`),
    enabled: campaignId > 0,
  });
}

/** The campaign's stash places, for the session editor's place lists. */
export function useStashPlaces(campaignId: number): StashPlaceOption[] {
  const { data } = useStash(campaignId);
  return useMemo(() => stashPlaceOptions(data ?? []), [data]);
}

// Stash changes reach sessions (placements) and characters (holdings), so
// every mutation refreshes the campaign's views, not only the stash list.
function useInvalidateCampaign(campaignId: number) {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["campaigns", campaignId] });
    qc.invalidateQueries({ queryKey: ["sessions"] });
    qc.invalidateQueries({ queryKey: ["characters"] });
  };
}

export function useCreateStashEntry(campaignId: number) {
  const invalidate = useInvalidateCampaign(campaignId);
  return useMutation({
    mutationFn: (content: StashContent) =>
      api<{ id: number; updatedAt: string }>(`/api/campaigns/${campaignId}/stash`, { method: "POST", body: content }),
    onSuccess: invalidate,
  });
}

export function useUpdateStashEntry(campaignId: number) {
  const invalidate = useInvalidateCampaign(campaignId);
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: Record<string, unknown> }) =>
      api(`/api/campaigns/${campaignId}/stash/${id}`, { method: "PUT", body: { data } }),
    onSuccess: invalidate,
  });
}

export function useDeleteStashEntry(campaignId: number) {
  const invalidate = useInvalidateCampaign(campaignId);
  return useMutation({
    mutationFn: (id: number) => api(`/api/campaigns/${campaignId}/stash/${id}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });
}

export function usePlaceStashEntry(campaignId: number) {
  const invalidate = useInvalidateCampaign(campaignId);
  return useMutation({
    mutationFn: ({ id, placement }: { id: number; placement: PlaceStashEntryInput }) =>
      api(`/api/campaigns/${campaignId}/stash/${id}/place`, { method: "POST", body: placement }),
    onSuccess: invalidate,
  });
}

export function useGiveStashEntry(campaignId: number) {
  const invalidate = useInvalidateCampaign(campaignId);
  return useMutation({
    mutationFn: ({ id, characterId }: { id: number; characterId: number }) =>
      api(`/api/campaigns/${campaignId}/stash/${id}/give`, { method: "POST", body: { characterId } }),
    onSuccess: invalidate,
  });
}

/**
 * The DM sets a piece of DM equipment's price, stock and tick in the custom
 * shop (only the fields sent). The stash list and the shop's state follow.
 * Errors toast by the mutation cache.
 */
export function useSetStashShop(campaignId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: StashShopInput }) =>
      api<StashShop>(`/api/campaigns/${campaignId}/stash/${id}/shop`, { method: "PATCH", body: input }),
    onSettled: () =>
      Promise.all([qc.invalidateQueries({ queryKey: stashKey(campaignId) }), qc.invalidateQueries({ queryKey: shopKey(campaignId) })]),
  });
}
