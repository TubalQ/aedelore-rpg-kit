"use client";

import { hydratePublicSystem } from "@/systems/runtime";
import type { PublicSystem } from "@/systems/types";
import { GameTextsContext } from "@/lib/i18n/locale-context";

// Hydrates the client-side runtime holder with the public part of the
// DB-loaded active system (the theme, the palettes and the game's texts in the
// reader's language), which every page's client components read. The kinds
// the signed-in app reads come with <AppSystemProvider>. Set synchronously
// during render (before children render) so SSR and the first client render
// agree - no hydration mismatch. Idempotent.
export function SystemProvider({
  system,
  children,
}: {
  system: PublicSystem;
  children: React.ReactNode;
}) {
  hydratePublicSystem(system);
  return <GameTextsContext value={system.texts}>{children}</GameTextsContext>;
}
