"use client";

import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { stealKey, useStealClose } from "@/hooks/useSteal";
import type { StealView } from "@/lib/db/queries/steal";

/** A little past the bag's time, so the server's clock has passed it too when the view is read again. */
const AFTER_LIMIT_MS = 500;

/**
 * The open bag's time limit in the steal dialog. When the time the view gave
 * (`bag.msLeft`, counted from `receivedAt`, when the view arrived) has run
 * out, the view is read again, and it then shows the try as spent. A view
 * that says the stored bag expired (`expired`) gets one close, which writes
 * the spent try on the server, so the band's "spent" follows; the server
 * spends only a bag whose time it has seen run out, or one still open, and
 * this sends it only for the first.
 */
export function useStealBagExpiry(characterId: number, view: StealView | undefined, receivedAt: number): void {
  const qc = useQueryClient();
  const { mutate } = useStealClose(characterId);
  const msLeft = view?.bag && !view.state?.done ? view.bag.msLeft : null;
  const expired = view?.expired === true;
  const sent = useRef(false);

  useEffect(() => {
    if (msLeft === null) return;
    const wait = Math.max(0, receivedAt + msLeft - Date.now()) + AFTER_LIMIT_MS;
    const timer = setTimeout(() => void qc.invalidateQueries({ queryKey: stealKey(characterId) }), wait);
    return () => clearTimeout(timer);
  }, [qc, characterId, msLeft, receivedAt]);

  useEffect(() => {
    if (!expired) {
      sent.current = false;
      return;
    }
    if (sent.current) return;
    sent.current = true;
    mutate({ keepalive: false });
  }, [expired, mutate]);
}
