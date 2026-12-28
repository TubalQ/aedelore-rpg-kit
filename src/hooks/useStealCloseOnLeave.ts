"use client";

import { useCallback, useEffect, useRef } from "react";
import { useStealClose } from "@/hooks/useSteal";

export interface StealCloseOnLeave {
  /** Closes the dialog (its X, Escape, the backdrop): ends the try first when a bag is open. */
  close: () => void;
  /** Hands over a roll in flight, so a close made meanwhile waits for it. */
  track: <R>(roll: Promise<R>) => Promise<R>;
}

/**
 * Closing the steal dialog with a bag open ends the try. Every way out
 * sends the close action once while a bag is open and the try is not spent. The dialog's own close (`close`), its unmount
 * (navigation away), and the page going away (pagehide, a reload or a
 * closed tab, sent with keepalive). A close made while a roll is in flight
 * waits for it and then sends the close whatever the roll did: an open that
 * succeeded meanwhile is ended, and after a failed open or a take the close
 * finds no bag open and changes nothing on the server. On pagehide there is
 * no time to wait, so the close goes at once. Opening the dialog never ends
 * a bag by itself: one already open may be shown in another tab or device.
 * `bagOpen` is null while the view loads.
 */
export function useStealCloseOnLeave(characterId: number, bagOpen: boolean | null, onClose: () => void): StealCloseOnLeave {
  const { mutate } = useStealClose(characterId);
  const open = useRef(bagOpen === true);
  const sent = useRef(false);
  const pending = useRef<Promise<unknown> | null>(null);
  const unmountTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const end = useCallback(
    (keepalive: boolean) => {
      const roll = pending.current;
      if (sent.current || (!roll && !open.current)) return;
      sent.current = true;
      // The page is going away: no time to wait for a roll in flight.
      if (keepalive) {
        mutate({ keepalive: true });
        return;
      }
      const send = () => mutate({ keepalive: false });
      if (roll) void roll.then(send, send);
      else send();
    },
    [mutate],
  );

  useEffect(() => {
    open.current = bagOpen === true;
    // A bag opened after an earlier close of this dialog is a new one to end.
    if (bagOpen) sent.current = false;
  }, [bagOpen]);

  const track = useCallback(<R,>(roll: Promise<R>): Promise<R> => {
    pending.current = roll;
    const settled = () => {
      if (pending.current === roll) pending.current = null;
    };
    roll.then(settled, settled);
    return roll;
  }, []);

  const close = useCallback(() => {
    end(false);
    onClose();
  }, [end, onClose]);

  useEffect(() => {
    const onHide = () => end(true);
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, [end]);

  // An unmount without a close (navigation away). Deferred a tick and
  // cancelled by a mount meanwhile, so React's development double mount does
  // not end the try of a dialog that stays open.
  useEffect(() => {
    clearTimeout(unmountTimer.current);
    return () => {
      unmountTimer.current = setTimeout(() => end(false), 0);
    };
  }, [end]);

  return { close, track };
}
