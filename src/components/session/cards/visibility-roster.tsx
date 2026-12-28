"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { CharacterRef } from "@/lib/schemas/session";

const VisibilityRoster = createContext<readonly CharacterRef[]>([]);

/**
 * The campaign's characters a session entry can be shown to, for every
 * visibility picker in the session editor (the cards are many levels down).
 */
export function VisibilityRosterProvider({ characters, children }: { characters: readonly CharacterRef[]; children: ReactNode }) {
  const roster = useMemo(() => characters.map((c) => ({ id: c.id, name: c.name })), [characters]);
  return <VisibilityRoster value={roster}>{children}</VisibilityRoster>;
}

export function useVisibilityRoster(): readonly CharacterRef[] {
  return useContext(VisibilityRoster);
}
