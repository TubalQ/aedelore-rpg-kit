"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { TRASH_KEY, useUndoableTrash } from "@/hooks/useTrash";
import { api, type SendOptions } from "@/lib/api/client";
import { cancelRowRefetch, writeSavedRow } from "@/hooks/saved-row";
import type { CampaignCharacter } from "@/lib/db/queries/campaigns";
import type { CharacterResponse, UpdateCharacterInput, LockStepInput, SpendXpInput } from "@/lib/schemas/character";
import { livePollMs, useLiveStreams } from "@/hooks/live-streams";

const CHARACTERS_KEY = ["characters"] as const;

export function characterKey(id: number) {
  return ["characters", id] as const;
}

export function useCharacters() {
  return useQuery({
    queryKey: CHARACTERS_KEY,
    queryFn: () => api<CharacterResponse[]>("/api/characters"),
  });
}

export function useCharacter(id: number) {
  useLiveStreams();
  return useQuery({
    queryKey: characterKey(id),
    queryFn: () => api<CharacterResponse>(`/api/characters/${id}`),
    enabled: id > 0,
    // Slower while the campaign's stream is healthy (livePollMs); a sheet
    // outside a campaign has no stream and polls as always.
    refetchInterval: (query) => livePollMs(query.state.data?.campaignId, 30_000),
  });
}

/**
 * The character wizard's final step: ONE request that creates the character
 * finished (name, race and class with their starting data, and the rest of the
 * chosen data) in one write on the server. A failure leaves no half
 * character, and pressing "Create" again cannot make a second one. Nothing is
 * created before the user confirms.
 */
export function useCreateCharacterWithSetup() {
  const qc = useQueryClient();
  return useMutation({
    // The wizard shows the error itself, and keeps it on screen.
    meta: { handlesErrors: true },
    mutationFn: async (input: {
      name: string;
      raceClass: { race: string; class: string; religion?: string } | null;
      data: Record<string, unknown>;
    }) =>
      api<{ id: number }>("/api/characters", {
        method: "POST",
        body: {
          name: input.name,
          campaignId: null,
          ...(input.raceClass ? { raceClass: input.raceClass } : {}),
          ...(Object.keys(input.data).length > 0 ? { data: input.data } : {}),
        },
      }).then((created) => ({ id: created.id })),
    onSettled: () => qc.invalidateQueries({ queryKey: CHARACTERS_KEY }),
  });
}

/** A save's answer: the character, and the keys not written because they changed meanwhile. */
export type UpdateCharacterResponse = CharacterResponse & { conflicts?: string[] };

export function useUpdateCharacter(id: number, options: { handlesErrors?: boolean } = {}) {
  const qc = useQueryClient();
  return useMutation({
    meta: { handlesErrors: options.handlesErrors },
    mutationFn: ({ send, ...input }: UpdateCharacterInput & { send?: SendOptions }) =>
      api<UpdateCharacterResponse>(`/api/characters/${id}`, {
        method: "PUT",
        body: input,
        ...send,
      }),
    onMutate: () => cancelRowRefetch(qc, characterKey(id)),
    onSuccess: async (data) => {
      const { conflicts: _conflicts, ...row } = data;
      // Merge (inte ersätt) så vy-only-fält som `viewerIsDm` - som PUT-svaret inte
      // innehåller - bevaras från GET-cachen; annars tappas DM-läget vid varje sparning.
      await writeSavedRow<CharacterResponse>(qc, characterKey(id), (old) =>
        old ? { ...old, ...row } : row,
      );
      qc.invalidateQueries({ queryKey: CHARACTERS_KEY, exact: true });
    },
  });
}

/**
 * A new name for a character (outside a campaign its owner, inside one the
 * campaign's DM). The name shows wherever the character does: its sheet, the
 * lists, and in a campaign the party, the player view, the stash and the
 * sessions (which show a character's current name, lib/session/character-refs.ts).
 * The caller shows a failure itself, next to the field.
 */
export function useRenameCharacter(id: number, campaignId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    meta: { handlesErrors: true },
    mutationFn: (name: string) => api<UpdateCharacterResponse>(`/api/characters/${id}`, { method: "PUT", body: { name } }),
    onMutate: () => cancelRowRefetch(qc, characterKey(id)),
    onSuccess: async ({ name }) => {
      const renamed = <T extends { id: number; name: string }>(c: T): T => (c.id === id ? { ...c, name } : c);
      // Only a sheet already in the cache: a row without the viewer's fields
      // (viewerIsDm) would open the DM's view of the sheet as the owner's.
      await writeSavedRow<CharacterResponse>(qc, characterKey(id), (old) => (old ? { ...old, name } : old));
      qc.setQueryData<CharacterResponse[]>(CHARACTERS_KEY, (list) => list?.map(renamed));
      qc.invalidateQueries({ queryKey: CHARACTERS_KEY, exact: true });
      if (campaignId === null) return;
      qc.setQueryData<CampaignCharacter[]>(["campaigns", campaignId, "characters"], (list) => list?.map(renamed));
      qc.invalidateQueries({ queryKey: ["campaigns", campaignId] });
      qc.invalidateQueries({ queryKey: ["sessions"] });
    },
  });
}

export function useDeleteCharacter() {
  const qc = useQueryClient();
  const notifyTrash = useUndoableTrash();
  return useMutation({
    mutationFn: (id: number) =>
      api<{ success: boolean }>(`/api/characters/${id}`, {
        method: "DELETE",
      }),
    onSuccess: (_data, id) => {
      qc.invalidateQueries({ queryKey: CHARACTERS_KEY });
      qc.invalidateQueries({ queryKey: TRASH_KEY });
      notifyTrash("characters", id);
    },
  });
}

export function useLockStep(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: LockStepInput) =>
      api<CharacterResponse>(`/api/characters/${id}/lock`, {
        method: "POST",
        body: input,
      }),
    onMutate: () => cancelRowRefetch(qc, characterKey(id)),
    onSuccess: async (data) => {
      await writeSavedRow<CharacterResponse>(qc, characterKey(id), data);
      // Lock status is shown in the character list and DM party/build views.
      qc.invalidateQueries({ queryKey: CHARACTERS_KEY, exact: true });
      qc.invalidateQueries({ queryKey: ["campaigns"] });
    },
  });
}

export function useSpendXp(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (deltas: SpendXpInput) =>
      api<CharacterResponse>(`/api/characters/${id}/xp`, {
        method: "POST",
        body: deltas,
      }),
    onMutate: () => cancelRowRefetch(qc, characterKey(id)),
    onSuccess: async (data) => {
      await writeSavedRow<CharacterResponse>(qc, characterKey(id), data);
      qc.invalidateQueries({ queryKey: CHARACTERS_KEY, exact: true });
      // XP totals also surface in the player's campaign view.
      qc.invalidateQueries({ queryKey: ["campaigns"] });
    },
  });
}
