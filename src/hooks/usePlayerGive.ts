"use client";

import { useCallback } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { characterKey } from "@/hooks/useCharacters";
import { useCampaignPlayers } from "@/hooks/useCampaigns";
import type { CampaignPlayer } from "@/lib/schemas/campaign";
import type { PlayerGive, PlayerGiveItem } from "@/lib/schemas/character";
import { useToastStore } from "@/stores/toast-store";
import { useT } from "@/lib/i18n";
import { useSheetAction } from "@/hooks/useSheetAction";
import { startingGearLocked } from "@/lib/character/starting-gear";

/** Another character in the campaign that something can be given to. */
export type GiveRecipient = NonNullable<CampaignPlayer["character"]>;

/** What the sheet's give buttons need; absent when the viewer cannot give from this sheet. */
export interface SheetGive {
  recipients: GiveRecipient[];
  pending: boolean;
  /** The character's starting gear stays with it (startingGearLocked): its starting rows show a hint instead of Give. */
  startingGearLocked: boolean;
  /** Saves the sheet's pending edits, then gives; true when the item was given. */
  give: (item: PlayerGiveItem, to: GiveRecipient, what: string) => Promise<boolean>;
}

type GiveVariables = { input: PlayerGive; what: string; toName: string };

/**
 * POST /api/characters/{id}/give: the character hands an item to another
 * character in its campaign, as a move. A failure is shown by the global
 * mutation error toast in the player's language (errorMessage).
 */
export function usePlayerGive(characterId: number) {
  const qc = useQueryClient();
  const { t } = useT();
  const addToast = useToastStore((s) => s.addToast);
  return useMutation({
    mutationFn: ({ input }: GiveVariables) =>
      api<{ ok: true }>(`/api/characters/${characterId}/give`, { method: "POST", body: input }),
    onSuccess: (_data, { what, toName }) => {
      void qc.invalidateQueries({ queryKey: characterKey(characterId) });
      void qc.invalidateQueries({ queryKey: ["characters"] });
      addToast(t("play.given", { name: toName, what }), "success");
    },
  });
}

/** The other characters of the campaign, without this one and members with no character. */
export function giveRecipients(players: readonly CampaignPlayer[] | undefined, ownId: number): GiveRecipient[] {
  return (players ?? []).flatMap((p) => (p.character && p.character.id !== ownId ? [p.character] : []));
}

interface SheetGiveOptions {
  characterId: number;
  campaignId: number | null;
  /** The campaign's DM looking at a player's sheet: only the owner gives. */
  viewerIsDm: boolean;
  /** Whether the character's race and class step is locked (startingGearLocked). */
  raceClassLocked: boolean;
  /** The sheet's autosave flush: false when its pending edits could not be saved. */
  flush: () => Promise<boolean>;
}

/**
 * Giving from the character sheet, for the owner of a character in a
 * campaign. The sheet's pending edits are saved first, so a pack edit still
 * waiting out the autosave pause is neither lost nor read against a stale row.
 */
export function useSheetGive({ characterId, campaignId, viewerIsDm, raceClassLocked, flush }: SheetGiveOptions): SheetGive | undefined {
  const allowed = campaignId != null && campaignId > 0 && !viewerIsDm;
  const { data: players } = useCampaignPlayers(allowed ? campaignId : 0);
  const mutation = usePlayerGive(characterId);
  const { pending, act } = useSheetAction({ flush, run: mutation.mutateAsync, flushFailedKey: "give.flushFailed" });
  const give = useCallback(
    async (item: PlayerGiveItem, to: GiveRecipient, what: string): Promise<boolean> =>
      (await act({ input: { toCharacterId: to.id, item }, what, toName: to.name })).ok,
    [act],
  );

  if (!allowed) return undefined;
  return { recipients: giveRecipients(players, characterId), pending, startingGearLocked: startingGearLocked({ raceClassLocked }), give };
}
