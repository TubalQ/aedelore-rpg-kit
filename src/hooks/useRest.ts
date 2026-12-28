"use client";

import { useCallback } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { characterKey } from "@/hooks/useCharacters";
import type { RestChange, RestKind } from "@/lib/domain/rest";
import { useToastStore } from "@/stores/toast-store";
import { useSheetAction } from "@/hooks/useSheetAction";
import { useT } from "@/lib/i18n";
import { restSummary } from "@/lib/character/rest-text";

/** What POST /api/characters/{id}/rest answers. */
export interface RestResponse {
  kind: RestKind;
  changes: RestChange[];
  /** A long rest gave back a spent try at stealing. */
  stealReset?: boolean;
}

/** The sheet's rest buttons: one rest at a time, after the sheet's pending edits are saved. */
export interface SheetRest {
  pending: boolean;
  /** True when the character rested. A refusal is shown by the global mutation error toast. */
  rest: (kind: RestKind) => Promise<boolean>;
}

/**
 * A short or a long rest from the sheet, by the owner or the
 * campaign's DM. The server works it out on the stored row and rolls the HP
 * dice; the sheet's pending edits are saved first, so an HP change still
 * waiting out the autosave pause is counted, and the result is shown in a
 * toast with the roll.
 */
export function useSheetRest(characterId: number, flush: () => Promise<boolean>): SheetRest {
  const qc = useQueryClient();
  const { t } = useT();
  const addToast = useToastStore((s) => s.addToast);
  const mutation = useMutation({
    mutationFn: (kind: RestKind) => api<RestResponse>(`/api/characters/${characterId}/rest`, { method: "POST", body: { kind } }),
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: characterKey(characterId) });
      void qc.invalidateQueries({ queryKey: ["characters"] });
      addToast(restSummary(res.kind, res.changes, t, res.stealReset === true), "success");
    },
  });
  const { pending, act } = useSheetAction({ flush, run: mutation.mutateAsync, flushFailedKey: "rest.flushFailed" });
  const rest = useCallback(async (kind: RestKind): Promise<boolean> => (await act(kind)).ok, [act]);
  return { pending, rest };
}
