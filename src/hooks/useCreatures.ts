"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { Bestiary } from "@/lib/schemas/system-data";

/** The bestiary as /api/creatures serves it: the creatures, their tiers and morale levels, and when it changed. */
export type CreaturesData = Pick<Bestiary, "creatures" | "tiers" | "morales" | "swarmSize" | "texts"> & {
  updatedAt: string | null;
};

export const creaturesKey = ["creatures"] as const;

/** The system's bestiary (empty in a system without one). */
export function useCreatures(enabled = true) {
  return useQuery({
    queryKey: creaturesKey,
    queryFn: () => api<CreaturesData>("/api/creatures"),
    enabled,
    staleTime: 60_000,
  });
}
