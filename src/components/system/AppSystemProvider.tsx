"use client";

import { hydrateAppKinds } from "@/systems/runtime";
import type { AppKinds } from "@/systems/types";

// Hydrates the client-side runtime holder with the kinds the signed-in app
// reads (races, classes, weapons, spells ...) through the domain proxies,
// beside the public part <SystemProvider> set. Sent by the (app) layout only,
// so a public page does not carry them. Set synchronously during render, as
// SystemProvider. Idempotent.
export function AppSystemProvider({ kinds, children }: { kinds: AppKinds; children: React.ReactNode }) {
  hydrateAppKinds(kinds);
  return <>{children}</>;
}
