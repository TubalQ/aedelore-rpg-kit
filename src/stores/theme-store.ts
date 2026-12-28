"use client";

import type { ThemeId } from "@/lib/domain/themes";
import { create } from "zustand";
import {
  DEFAULT_THEME,
  THEME_MODES,
  resolvePalettes,
  pickDefaultThemeId,
  paletteIsLight,
  withOnAccent,
  withThemeAccent,
  type Palette,
  type ThemeMode,
} from "@/lib/domain/themes";
import { getPublicSystem } from "@/systems/runtime";
import { readStored, removeStored, writeStored } from "@/lib/utils/safe-storage";

// Palettes are now live game-system data (edited in /system-admin), read from
// the active system with its bundled seed palettes as fallback (see themes.ts helpers).

function palettes(): Record<string, Palette> {
  return withOnAccent(
    withThemeAccent(
      resolvePalettes(getPublicSystem().palettes),
      getPublicSystem().theme,
    ),
  );
}

function defaultThemeId(): ThemeId {
  return pickDefaultThemeId(palettes());
}

/** Whether a palette id names a live palette. */
export function isThemeId(id: string): boolean {
  return Object.hasOwn(palettes(), id);
}

/** Light or dark, derived from the palette's page background (no stored flag). */
export function themeModeOf(id: ThemeId): ThemeMode {
  const p = palettes()[id];
  return p && paletteIsLight(p.colors) ? "light" : "dark";
}

/** The palette a bare light/dark toggle lands on when no per-mode memory exists:
    the default for dark, the first light palette for light. */
function defaultForMode(mode: ThemeMode): ThemeId {
  const ids = Object.keys(palettes());
  if (mode === "dark") {
    return themeModeOf(DEFAULT_THEME) === "dark"
      ? DEFAULT_THEME
      : ids.find((id) => themeModeOf(id) === "dark") ?? DEFAULT_THEME;
  }
  return ids.find((id) => themeModeOf(id) === "light") ?? defaultThemeId();
}

const modeKey = (mode: ThemeMode): string => `aedelore-theme-${mode}`;

interface ThemeState {
  themeId: ThemeId;
  /** The palette last chosen in each mode, where the light/dark toggle lands. */
  perMode: Partial<Record<ThemeMode, ThemeId>>;
  hydrated: boolean;
  /** Chosen in this browser (stored), not just the default. */
  chosenHere: boolean;
  setTheme: (id: ThemeId) => void;
  /** Remembers where the toggle lands in a mode, without showing it. */
  rememberForMode: (mode: ThemeMode, id: ThemeId) => void;
  toggleMode: () => void;
  hydrate: () => void;
  /** Drops this browser's choice (palette and memory per mode): the default shows, nothing is chosen here. */
  forgetChoice: () => void;
}

function applyTheme(id: ThemeId) {
  const theme = palettes()[id];
  if (!theme) return;
  const style = document.documentElement.style;
  // Palettes set different keys (one light palette alone sets the red, green, blue and
  // cyan accents): a key the new palette leaves out falls back to the
  // globals.css default instead of keeping the previous palette's value.
  const stale = Array.from(style).filter(
    (prop) => prop.startsWith("--color-") && !Object.hasOwn(theme.colors, prop.slice("--color-".length)),
  );
  for (const prop of stale) style.removeProperty(prop);
  for (const [key, value] of Object.entries(theme.colors)) {
    style.setProperty(`--color-${key}`, value);
  }
  // Native controls (scrollbars, select dropdowns) follow the palette's mode.
  const scheme = paletteIsLight(theme.colors) ? "light" : "dark";
  style.colorScheme = scheme;
  // globals.css keys light-palette fixes on it.
  document.documentElement.setAttribute("data-scheme", scheme);
  document.documentElement.setAttribute("data-theme", id);
}

// Signed in, the palette and the palette per mode follow the account
// (useAccountPreferencesSync).
// localStorage keeps a copy that <ThemeScript> paints before first render, and
// the palette of visitors who are not signed in.
export const useThemeStore = create<ThemeState>((set, get) => ({
  themeId: DEFAULT_THEME,
  perMode: {},
  hydrated: false,
  chosenHere: false,
  setTheme: (id) => {
    writeStored("aedelore-theme", id);
    // Remember the last choice per mode so the light/dark toggle is reversible
    // and respects a user who picked e.g. Ember instead of the default dark.
    const mode = themeModeOf(id);
    writeStored(modeKey(mode), id);
    applyTheme(id);
    set({ themeId: id, chosenHere: true, perMode: { ...get().perMode, [mode]: id } });
  },
  rememberForMode: (mode, id) => {
    writeStored(modeKey(mode), id);
    set({ perMode: { ...get().perMode, [mode]: id } });
  },
  toggleMode: () => {
    const target: ThemeMode = themeModeOf(get().themeId) === "dark" ? "light" : "dark";
    const remembered = get().perMode[target];
    // The mode follows the colours, which /system-admin can change: a memory
    // that no longer fits its mode is passed over.
    const id =
      remembered !== undefined && isThemeId(remembered) && themeModeOf(remembered) === target
        ? remembered
        : defaultForMode(target);
    get().setTheme(id);
  },
  hydrate: () => {
    const stored = readStored("aedelore-theme");
    const chosen = stored !== null && isThemeId(stored);
    const id = chosen ? stored : defaultThemeId();
    const perMode: Partial<Record<ThemeMode, ThemeId>> = {};
    for (const mode of THEME_MODES) {
      const remembered = readStored(modeKey(mode));
      if (remembered !== null && isThemeId(remembered)) perMode[mode] = remembered;
    }
    applyTheme(id);
    set({ themeId: id, perMode, hydrated: true, chosenHere: chosen });
  },
  forgetChoice: () => {
    removeStored("aedelore-theme");
    for (const mode of THEME_MODES) removeStored(modeKey(mode));
    const id = defaultThemeId();
    applyTheme(id);
    set({ themeId: id, perMode: {}, chosenHere: false });
  },
}));
