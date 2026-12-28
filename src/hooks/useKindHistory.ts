"use client";

import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { KindHistory } from "@/lib/db/queries/system-data";

/** The query key of a kind's history; a save or restore of the kind refreshes it. */
export const kindHistoryKey = (kind: string): readonly ["sa-history", string] => ["sa-history", kind];

/** The earlier versions of one kind of the rules data, asked for only while `enabled` (the list is open). */
export function useKindHistory(kind: string, enabled: boolean): UseQueryResult<KindHistory> {
  return useQuery({
    queryKey: kindHistoryKey(kind),
    queryFn: () => api<KindHistory>(`/api/system-admin/${kind}/history`),
    enabled,
    // An open list asks again on return, like the editor above it.
    staleTime: 0,
  });
}
