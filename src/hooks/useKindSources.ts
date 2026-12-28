"use client";

import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { KindSource } from "@/systems/load";

/** The query key of the kind sources; a save in the editor refreshes it. */
export const KIND_SOURCES_KEY = ["sa-sources"] as const;

/** Where the game reads each kind of the game system from: its row, or the bundled seed and why. */
export function useKindSources(): UseQueryResult<{ kinds: KindSource[] }> {
  return useQuery({ queryKey: KIND_SOURCES_KEY, queryFn: () => api<{ kinds: KindSource[] }>("/api/system-admin/sources") });
}
