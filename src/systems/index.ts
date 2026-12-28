// ─── System registry + active-system selection ──────────
//
// Register every available system here. The active one is
// chosen at build/runtime via NEXT_PUBLIC_ACTIVE_SYSTEM
// (defaults to "example"). The domain layer reads its data
// from `activeSystem`, so swapping systems needs NO code
// changes - only this env var.
//
// To add your own game, copy src/systems/example to
// src/systems/<name>, register it below, and set the env var.
// See docs/BUILD-YOUR-OWN-SYSTEM.md.

import type { GameSystem } from "@/systems/types";
import { example } from "@/systems/example";

export const SYSTEMS: Readonly<Record<string, GameSystem>> = {
  example,
};

// Single source of truth for the default system id. The server loaders
// (systems/load.ts, lib/db/queries/system-data.ts) import this too, so the
// client domain layer and the server can never disagree on the active system.
export const DEFAULT_SYSTEM = "example";

const requested = process.env.NEXT_PUBLIC_ACTIVE_SYSTEM ?? DEFAULT_SYSTEM;

export const activeSystem: GameSystem = SYSTEMS[requested] ?? example;

// The bestiary's values (the creatures kind) are not part of GameSystem: they
// are large and only the server reads them (the bestiary pages,
// /api/game-data, /system-admin), so the pages do not send them to every
// browser. A system's seed file is read on demand and parsed by
// src/systems/load.ts (loadCreatures).
export const SEED_CREATURES: Readonly<Record<string, () => Promise<unknown>>> = {
  example: () => import("@/systems/example/creatures.json").then((m) => m.default),
};

export type { GameSystem } from "@/systems/types";
