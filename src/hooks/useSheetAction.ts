"use client";

import { useCallback, useRef, useState } from "react";
import { useToastStore } from "@/stores/toast-store";
import { useT, type TranslationKey } from "@/lib/i18n";

/** How one act ended: its result, or why there is none. */
export type SheetActionOutcome<R> = { ok: true; result: R } | { ok: false; reason: "busy" | "flushFailed" | "failed" };

export interface SheetActionOptions<V, R> {
  /** The sheet's autosave flush: false when its pending edits could not be saved. */
  flush: () => Promise<boolean>;
  /**
   * The server action: the mutateAsync of a useMutation WITHOUT
   * meta.handlesErrors, so the MutationCache (providers.tsx) shows its
   * failure (rule 4) and this hook adds no toast of its own for it.
   */
  run: (vars: V) => Promise<R>;
  /** The error toast shown when the sheet's pending edits could not be saved first. */
  flushFailedKey: TranslationKey;
}

export interface SheetAction<V, R> {
  /** True from the click until the action settled, the flush included. */
  pending: boolean;
  act: (vars: V) => Promise<SheetActionOutcome<R>>;
}

/**
 * "Save the sheet, then the action": a server action from the sheet
 * (rest, give, shop, steal) runs on the stored row, so the sheet's pending
 * edits are saved first, or the action would read a stale row and the next
 * autosave would write over its result. One action at a time from the click
 * on: the flush can be a round trip, and a second click meanwhile would pay,
 * give or roll twice. A failed flush (false or thrown) shows flushFailedKey;
 * the caller shows its own success toast.
 */
export function useSheetAction<V, R>({ flush, run, flushFailedKey }: SheetActionOptions<V, R>): SheetAction<V, R> {
  const { t } = useT();
  const addToast = useToastStore((s) => s.addToast);
  const busy = useRef(false);
  const [pending, setPending] = useState(false);

  const act = useCallback(
    async (vars: V): Promise<SheetActionOutcome<R>> => {
      if (busy.current) return { ok: false, reason: "busy" };
      busy.current = true;
      setPending(true);
      try {
        let saved: boolean;
        try {
          saved = await flush();
        } catch {
          saved = false;
        }
        if (!saved) {
          addToast(t(flushFailedKey), "error");
          return { ok: false, reason: "flushFailed" };
        }
        try {
          return { ok: true, result: await run(vars) };
        } catch {
          // Already shown: the mutation cache toasts every failed mutation.
          return { ok: false, reason: "failed" };
        }
      } finally {
        busy.current = false;
        setPending(false);
      }
    },
    [flush, run, flushFailedKey, addToast, t],
  );

  return { pending, act };
}
