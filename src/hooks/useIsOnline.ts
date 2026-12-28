"use client";

import { useSyncExternalStore } from "react";
import { onlineManager } from "@tanstack/react-query";

const subscribe = (cb: () => void) => onlineManager.subscribe(cb);
const isOnline = () => onlineManager.isOnline();
const onServer = () => true;

/**
 * Whether React Query thinks the browser is online. Offline it pauses queries
 * and mutations (no error ever arrives), so views say so themselves.
 */
export function useIsOnline(): boolean {
  return useSyncExternalStore(subscribe, isOnline, onServer);
}
