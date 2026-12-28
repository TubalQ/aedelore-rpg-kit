"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { optionSourcesFrom, type SourceLists } from "@/lib/system-admin/editor-values";

/** The game system editor's cross-reference option sources (loaded once). */
export function useOptionSources(): SourceLists {
  // Their own keys: the editors read the same kinds under ["sa", kind],
  // and this query answers null on failure, which an editor would take for data.
  const attributes = useQuery({ queryKey: ["sa-source", "attributes"], queryFn: () => api<{ data: unknown }>("/api/system-admin/attributes").catch(() => null) });
  const weapons = useQuery({ queryKey: ["sa-source", "weapons"], queryFn: () => api<{ data: unknown }>("/api/system-admin/weapons") });
  const armor = useQuery({ queryKey: ["sa-source", "armor"], queryFn: () => api<{ data: unknown }>("/api/system-admin/armor") });
  const classes = useQuery({ queryKey: ["sa-source", "classes"], queryFn: () => api<{ data: unknown }>("/api/system-admin/classes") });

  return useMemo(
    () => optionSourcesFrom(attributes.data?.data, weapons.data?.data, armor.data?.data, classes.data?.data),
    [attributes.data, weapons.data, armor.data, classes.data],
  );
}
