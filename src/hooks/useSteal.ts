"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { characterKey } from "@/hooks/useCharacters";
import type { StealAction } from "@/lib/schemas/character";
import type { StealCloseResult, StealResult, StealView, TheftLogEntry } from "@/lib/db/queries/steal";

// Stealing from companions. The view sits under the character's key,
// so a live change to the campaign's characters (a theft writes the thief's
// row) refreshes it, also the target's "someone tried".

export function stealKey(characterId: number) {
  return [...characterKey(characterId), "steal"] as const;
}

/** The steal dialog's view, and the count of failed tries against the character, for its owner. */
export function useStealView(characterId: number, enabled: boolean) {
  return useQuery({
    queryKey: stealKey(characterId),
    queryFn: () => api<StealView>(`/api/characters/${characterId}/steal`),
    enabled: enabled && characterId > 0,
  });
}

/** A roll (open or take), or marking the tries against the character as read. Errors toast by the mutation cache. */
export function useStealAction(characterId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (action: StealAction) => api<StealResult | { success: true }>(`/api/characters/${characterId}/steal`, { method: "POST", body: action }),
    onSuccess: (res) => {
      if ("view" in res) qc.setQueryData(stealKey(characterId), res.view);
      // A theft changes the thief's quest items, DM equipment or pack, and the target's.
      void qc.invalidateQueries({ queryKey: ["characters"] });
    },
  });
}

/**
 * Ends the try of a bag left open (the dialog closed): no roll, the try is
 * spent. `keepalive` lets it outlive a page being closed. The answer's view
 * replaces the dialog's, and the characters refresh (the button's "spent").
 * Errors toast by the mutation cache; the callbacks here run also after the
 * dialog unmounted.
 */
export function useStealClose(characterId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ keepalive }: { keepalive: boolean }) =>
      api<StealCloseResult>(`/api/characters/${characterId}/steal`, { method: "POST", body: { action: "close" } satisfies StealAction, keepalive }),
    onSuccess: (res) => {
      qc.setQueryData(stealKey(characterId), res.view);
      void qc.invalidateQueries({ queryKey: ["characters"] });
    },
  });
}

function theftLogKey(campaignId: number) {
  return ["campaigns", campaignId, "characters", "thefts"] as const;
}

/** The DM's log of the campaign's steal rolls, under the campaign's characters, so it follows their live changes. */
export function useTheftLog(campaignId: number, enabled: boolean) {
  return useQuery({
    queryKey: theftLogKey(campaignId),
    queryFn: () => api<{ thefts: TheftLogEntry[] }>(`/api/campaigns/${campaignId}/thefts`),
    enabled: enabled && campaignId > 0,
  });
}

/** The DM clears the theft log; failed rolls the target has not seen stay. Errors toast by the mutation cache. */
export function useClearTheftLog(campaignId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ removed: number; kept: number }>(`/api/campaigns/${campaignId}/thefts`, { method: "DELETE" }),
    onSettled: () => qc.invalidateQueries({ queryKey: theftLogKey(campaignId) }),
  });
}
