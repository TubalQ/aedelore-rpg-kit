// ─── Runtime active-system holder ───────────────────────
//
// The domain layer used to read game data straight from the build-time
// bundled `activeSystem` (the JSON files). To make races/classes/weapons/...
// editable live in the admin UI, the data now lives in the database and is
// loaded at runtime. This module holds the "effective" system for the current
// JS context (one singleton per server process, one per browser tab) and the
// domain modules read from it through the `liveRecord` / `liveArray` proxies
// below - so every existing consumer keeps importing the same constants
// (`RACES`, `WEAPONS`, ...) with no change, but the values follow live edits.
//
// - Server: the root layout loads the system from the DB and calls setSystem()
//   per request (see src/systems/load.ts + app/layout.tsx). API routes are
//   bundled apart from the pages and get their own copy of this module:
//   withApi (src/lib/api/route-helpers.ts) makes the live system active before
//   every route; a route that never reads game data opts out with
//   `gameData: false`. Until a live system is set, the server plays on the
//   bundled seed: src/systems/server-seed.ts installs it, and load.ts and
//   route-helpers.ts import that module.
// - Client: <SystemProvider> (every page: the public part) and
//   <AppSystemProvider> (the signed-in app: the kinds) hydrate the same data
//   at render, before any child renders. The browser never holds the seed:
//   this module does not import it, so the seed JSON stays out of the client bundle
//   (client-bundle.test.ts keeps it so). Nothing in client code reads game
//   data before the provider has rendered.

import { mergeTexts, type GameTextKind, type KindTexts } from "@/lib/i18n/game-texts";
import type { ActiveSystem, AppKinds, GameSystem, PublicSystem } from "@/systems/types";

// The browser gets the system in two parts: the public part on every
// page (the root layout's SystemProvider: theme, palettes, the texts in the
// reader's language) and the kinds the app reads only in the signed-in app
// (the (app) layout's AppSystemProvider). The landing page is never sent.
// The server sets the whole system at once (setSystem).

let shown: PublicSystem | null = null;
let kinds: AppKinds | null = null;
/** The two together, read by the domain modules: null until both are here. */
let current: ActiveSystem | null = null;

/** The part of a system every page's client components read. */
export function publicSystem(system: PublicSystem): PublicSystem {
  return { id: system.id, name: system.name, theme: system.theme, palettes: system.palettes, texts: system.texts };
}

/** The kinds only the signed-in app reads in the browser: everything but the public part and the landing page. */
export function appKinds(system: AppKinds): AppKinds {
  return {
    races: system.races,
    classes: system.classes,
    religions: system.religions,
    weapons: system.weapons,
    armor: system.armor,
    spells: system.spells,
    transforms: system.transforms,
    attributes: system.attributes,
    voidCorruption: system.voidCorruption,
    rules: system.rules,
    potions: system.potions,
  };
}

function compose(): void {
  current = shown && kinds ? { ...shown, ...kinds } : null;
}

export function getSystem(): ActiveSystem {
  if (current) return current;
  if (shown) {
    throw new Error(
      "The game's kinds are not here: a public page holds only the theme, the palettes and the texts (getPublicSystem); the races, classes, weapons ... come with the signed-in app's <AppSystemProvider>",
    );
  }
  throw new Error(
    "No game system is active: the server installs the bundled seed (src/systems/server-seed.ts), the browser gets the live system from <SystemProvider>",
  );
}

/** The part of the system every page has: the theme, the palettes and the texts. */
export function getPublicSystem(): PublicSystem {
  if (shown) return shown;
  throw new Error(
    "No game system is active: the server installs the bundled seed (src/systems/server-seed.ts), the browser gets the live system from <SystemProvider>",
  );
}

/** The server's system for this request, whole (the root layout, withApi, the tests). */
export function setSystem(system: ActiveSystem): void {
  shown = publicSystem(system);
  kinds = appKinds(system);
  current = system;
}

/**
 * Makes the public part a page was sent with active. It carries the texts of
 * that page's reader's language only, so the languages already here are kept,
 * and so are the app's kinds: the server renders several readers' pages at
 * once from this one holder, a public page among them, and a browser that
 * changes back finds the language it had.
 */
export function hydratePublicSystem(system: PublicSystem): void {
  shown = { ...publicSystem(system), texts: mergeTexts(shown?.texts, system.texts) };
  compose();
}

/** Makes the kinds the signed-in app was sent with active, beside the public part. */
export function hydrateAppKinds(system: AppKinds): void {
  kinds = appKinds(system);
  compose();
}

/** The active system's texts for a kind in the languages the data has no fields for (none before a system is set). */
export function activeTexts(kind: GameTextKind): KindTexts | undefined {
  return shown?.texts?.[kind];
}

/**
 * Makes `system` active when none is yet: the server's seed fallback, which a
 * live system set later replaces, and which never replaces one already set.
 */
export function setDefaultSystem(system: GameSystem): void {
  if (!current && !shown) setSystem(system);
}

/**
 * A live, read-only Record view backed by the current system. Reads are
 * forwarded to whatever system is active *now*, so consumers that captured the
 * reference at import time still see live data.
 */
export function liveRecord<T>(
  pick: (s: ActiveSystem) => Readonly<Record<string, T>>,
): Readonly<Record<string, T>> {
  // Own keys only: with `in` and plain indexing, a race or class named
  // "constructor" or "toString" read Object.prototype's function, and the
  // sheet and the DM's party tab crashed on it.
  const own = (o: Readonly<Record<string, T>>, k: string | symbol): k is string =>
    typeof k === "string" && Object.hasOwn(o, k);
  return new Proxy({} as Record<string, T>, {
    get: (_t, k) => {
      const o = pick(getSystem());
      return own(o, k) ? o[k] : undefined;
    },
    has: (_t, k) => own(pick(getSystem()), k),
    ownKeys: () => Reflect.ownKeys(pick(getSystem())),
    getOwnPropertyDescriptor: (_t, k) => {
      const o = pick(getSystem());
      return own(o, k) ? { enumerable: true, configurable: true, value: o[k] } : undefined;
    },
  });
}

/** A live, read-only Array view backed by the current system. */
export function liveArray<T>(pick: (s: ActiveSystem) => readonly T[]): readonly T[] {
  return new Proxy([] as T[], {
    get: (_t, k) => Reflect.get(pick(getSystem()) as T[], k),
    has: (_t, k) => Reflect.has(pick(getSystem()) as T[], k),
    ownKeys: () => Reflect.ownKeys(pick(getSystem()) as T[]),
    getOwnPropertyDescriptor: (_t, k) =>
      Reflect.getOwnPropertyDescriptor(pick(getSystem()) as T[], k),
  });
}
