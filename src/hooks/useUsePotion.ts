"use client";

import { useCallback } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { characterKey } from "@/hooks/useCharacters";
import type { RestChange } from "@/lib/domain/rest";
import type { CharacterData } from "@/lib/schemas/character";
import { getPotions, potionLabel } from "@/lib/domain/potions";
import { potionUseSummary } from "@/lib/character/potion-text";
import { useToastStore } from "@/stores/toast-store";
import { useSheetAction } from "@/hooks/useSheetAction";
import { useT } from "@/lib/i18n";

/** What POST /api/characters/{id}/potion answers. */
export interface UsePotionResponse {
  character: { data: Pick<CharacterData, "potions"> };
  /** The id of the potion drunk. */
  potion: string;
  changes: RestChange[];
}

/** The sheet's Use buttons: one drink at a time, after the sheet's pending edits are saved. */
export interface SheetUsePotion {
  pending: boolean;
  /** True when the potion was drunk. A refusal is shown by the global mutation error toast. */
  use: (potionId: string) => Promise<boolean>;
}

/**
 * Drinking one potion from the sheet, by the owner or the campaign's DM. The
 * server takes one and works out what it gives on the stored row (the HP
 * roll, Arcana); the sheet's pending edits are saved first, so an HP change
 * still waiting out the autosave pause is counted, and the result is shown in
 * a toast with the roll.
 */
export function useSheetUsePotion(characterId: number, flush: () => Promise<boolean>): SheetUsePotion {
  const qc = useQueryClient();
  const { t, locale } = useT();
  const addToast = useToastStore((s) => s.addToast);
  const mutation = useMutation({
    mutationFn: (potionId: string) => api<UsePotionResponse>(`/api/characters/${characterId}/potion`, { method: "POST", body: { potionId } }),
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: characterKey(characterId) });
      void qc.invalidateQueries({ queryKey: ["characters"] });
      const potion = getPotions().find((p) => p.id === res.potion);
      const name = potion ? potionLabel(potion, locale) : res.potion;
      addToast(potionUseSummary(name, res.changes, res.character.data.potions[res.potion] ?? 0, t), "success");
    },
  });
  const { pending, act } = useSheetAction({ flush, run: mutation.mutateAsync, flushFailedKey: "potions.flushFailed" });
  const use = useCallback(async (potionId: string): Promise<boolean> => (await act(potionId)).ok, [act]);
  return { pending, use };
}
