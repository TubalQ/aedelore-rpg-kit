"use client";

import { useEffect, useState } from "react";
import { bagMsLeft } from "@/lib/domain/steal";
import type { StealState } from "@/lib/schemas/character";

/** A little past the bag's time, so a timer that fires early still finds it run out. */
const AFTER_LIMIT_MS = 50;

/**
 * The clock (milliseconds) to read a stored steal state by, for a display
 * that shows whether a try is spent (stealStateAt, stealSpentAt). It moves
 * when an open bag's time (`minutes` from its `openedAt`) runs out, so the
 * display turns to "spent" then without anything being written; a bag
 * without `openedAt` reads as run out from the first render. The browser's
 * clock: only the server decides what a take may do.
 */
export function useStealClock(state: StealState, minutes: number): number {
  const [now, setNow] = useState(() => Date.now());
  const open = !!state?.opened && !state.done;
  const openedAt = state?.openedAt;

  useEffect(() => {
    if (!open) return;
    const left = bagMsLeft(openedAt, minutes, Date.now());
    // Already shown as run out: nothing to wait for.
    if (left === 0 && bagMsLeft(openedAt, minutes, now) === 0) return;
    // A clock read before this bag was opened shows it open; once its time
    // has passed, the clock moves at once, otherwise when the time runs out.
    const timer = setTimeout(() => setNow(Date.now()), left === 0 ? 0 : left + AFTER_LIMIT_MS);
    return () => clearTimeout(timer);
  }, [open, openedAt, minutes, now]);

  return now;
}
