"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { characterKey, useUpdateCharacter } from "@/hooks/useCharacters";
import { useAutosave, type Autosave, type KeyRefusal } from "@/hooks/useAutosave";
import { CharacterDataSchema } from "@/lib/schemas/character";
import type { CharacterData } from "@/lib/schemas/character";
import {
  applyCharacterPatch,
  baseAfterSave,
  baseFor,
  mergeCharacterPatch,
  triedAfterFailure,
  triedAfterSave,
  triedFor,
  withBase,
  withoutCharacterKey,
  type SaveBase,
} from "@/lib/domain/character-patch";
import { keysRefusedWith } from "@/lib/character/owned-gear";
import { useToastStore } from "@/stores/toast-store";
import type { SendOptions } from "@/lib/api/client";
import { useT, type TranslationKey } from "@/lib/i18n";

const characterPatchKeys = (patch: Partial<CharacterData>): string[] => Object.keys(patch);

/** The patch without the refused key and the keys that go with it (keysRefusedWith); null when nothing is left. */
function withoutRefused(patch: Partial<CharacterData>, key: string): Partial<CharacterData> | null {
  let rest: Partial<CharacterData> | null = patch;
  for (const k of keysRefusedWith(key)) rest = rest && withoutCharacterKey(rest, k);
  return rest;
}

/** The server's data as the sheet reads it: invalid or missing data reads as a new sheet. */
function serverSheet(serverData: unknown): CharacterData {
  const parsed = CharacterDataSchema.safeParse(serverData);
  return parsed.success ? parsed.data : CharacterDataSchema.parse({});
}

/** Names for the sheet's lists in the "not saved, changed elsewhere" message. */
const CONFLICT_LABELS: Partial<Record<string, TranslationKey>> = {
  questItems: "questItems.title",
  questItemsArchived: "questItems.title",
  relationships: "relationships.title",
  equippedWeapons: "equipment.title",
  equippedArmor: "equipment.title",
  equippedShield: "equipment.title",
  wornItems: "dmEquipment.title",
  dmEquipment: "dmEquipment.title",
  inventory: "pack.title",
  potions: "potions.title",
  transformState: "transforms.title",
};

export interface CharacterSheetEditing {
  /** The sheet's data: the server's, with the user's unsaved edits on top. Null until the first load. */
  localData: CharacterData | null;
  autosave: Autosave<Partial<CharacterData>>;
  /** A typed change, saved after a short pause. */
  handleChange: (partial: Partial<CharacterData>) => void;
  /** A change saved at once (buttons, choices). */
  handleImmediate: (partial: Partial<CharacterData>) => void;
}

/**
 * The character sheet's editing: local data that follows the server without
 * losing what the user types, and the autosave that sends it.
 */
export function useCharacterSheetEditing(id: number, serverData: unknown): CharacterSheetEditing {
  const { t } = useT();
  // Autosave shows its own status pill with retry, so no global error toast.
  const update = useUpdateCharacter(id, { handlesErrors: true });
  const [localData, setLocalData] = useState<CharacterData | null>(null);

  // Each save carries the base of the keys it changes (their value when the
  // change began), so the server merges it with what others wrote meanwhile
  // instead of overwriting it. Keys changed while a save runs are noted
  // to know which bases are still needed afterwards.
  const baseRef = useRef<SaveBase>({});
  const touchedRef = useRef<Set<string>>(new Set());
  // What failed saves sent: a retry says so, in case the failed one landed.
  const triedRef = useRef<Record<string, unknown>>({});
  const addToast = useToastStore((s) => s.addToast);
  const notifyConflict = useCallback(
    (keys: readonly string[]) => {
      const fields = [...new Set(keys.map((k) => (CONFLICT_LABELS[k] ? t(CONFLICT_LABELS[k]) : k)))].join(", ");
      addToast(t("sheet.conflict", { fields }), "error");
    },
    [addToast, t],
  );

  // A key the server refused is dropped from the queue (useAutosave), with
  // the keys that go with it (keysRefusedWith: the owned gear's): its
  // base and what failed saves tried go with it, the field shows the stored
  // value again, and the sheet is fetched anew in case it has changed since.
  const qc = useQueryClient();
  const serverDataRef = useRef<unknown>(serverData);
  useEffect(() => {
    serverDataRef.current = serverData;
  }, [serverData]);
  const reloadKey = useCallback(
    (refused: string) => {
      const sheet = serverSheet(serverDataRef.current) as Record<string, unknown>;
      for (const key of keysRefusedWith(refused)) {
        const { [key]: _base, ...base } = baseRef.current;
        baseRef.current = base;
        const { [key]: _tried, ...tried } = triedRef.current;
        triedRef.current = tried;
        const stored = sheet[key];
        setLocalData((prev) => (prev ? ({ ...prev, [key]: stored } as CharacterData) : prev));
      }
      void qc.invalidateQueries({ queryKey: characterKey(id) });
    },
    [id, qc],
  );
  const fieldDropped = t("autosave.fieldDropped");
  const keyRefusal = useMemo<KeyRefusal<Partial<CharacterData>>>(
    () => ({ without: withoutRefused, reload: reloadKey, message: fieldDropped }),
    [reloadKey, fieldDropped],
  );

  const autosave = useAutosave<Partial<CharacterData>>({
    save: useCallback(
      async (patch: Partial<CharacterData>, send: SendOptions) => {
        touchedRef.current = new Set();
        const tried = triedFor(triedRef.current, patch);
        let saved: Awaited<ReturnType<typeof update.mutateAsync>>;
        try {
          saved = await update.mutateAsync({ data: patch, base: baseFor(baseRef.current, patch), ...(Object.keys(tried).length > 0 ? { tried } : {}), send });
        } catch (err) {
          triedRef.current = triedAfterFailure(triedRef.current, patch);
          throw err;
        }
        triedRef.current = triedAfterSave(triedRef.current, patch);
        const conflicts = saved.conflicts ?? [];
        baseRef.current = baseAfterSave(baseRef.current, patch, saved.data, touchedRef.current, conflicts);
        if (conflicts.length > 0) notifyConflict(conflicts);
        return saved;
      },
      [update, notifyConflict],
    ),
    merge: mergeCharacterPatch,
    keysOf: characterPatchKeys,
    lostMessage: t("autosave.lostCharacter"),
    keyRefusal,
  });
  const { schedule, dirtyKeys } = autosave;

  // Server data (first load, a save response, the 30 s poll) replaces local
  // data EXCEPT the fields with unsaved or in-flight edits, so a refresh never
  // rewinds what the user is typing. Adjusted during render when the server
  // data changes (React's pattern for state derived from a changing prop).
  const [syncedServerData, setSyncedServerData] = useState<unknown>(undefined);
  if (serverData && serverData !== syncedServerData) {
    setSyncedServerData(serverData);
    const server = serverSheet(serverData);
    const dirty = dirtyKeys();
    if (!localData || dirty.size === 0) {
      setLocalData(server);
    } else {
      const merged: Record<string, unknown> = { ...server };
      for (const key of dirty) merged[key] = localData[key as keyof CharacterData];
      setLocalData(merged as CharacterData);
    }
  }

  // The base is recorded at once, from the data last rendered: an immediate
  // save (the HP buttons) runs before a state updater would. Only a key's
  // first change is recorded, and that is the value the change started from.
  // (React runs pending effects before it handles the next click.)
  const renderedRef = useRef<CharacterData | null>(null);
  useEffect(() => {
    renderedRef.current = localData;
  }, [localData]);
  const applyLocally = useCallback((partial: Partial<CharacterData>) => {
    if (renderedRef.current) baseRef.current = withBase(baseRef.current, renderedRef.current, partial);
    for (const key of Object.keys(partial)) touchedRef.current.add(key);
    setLocalData((prev) => (prev ? applyCharacterPatch(prev, partial) : prev));
  }, []);

  const handleChange = useCallback(
    (partial: Partial<CharacterData>) => {
      applyLocally(partial);
      schedule(partial);
    },
    [applyLocally, schedule],
  );

  const handleImmediate = useCallback(
    (partial: Partial<CharacterData>) => {
      applyLocally(partial);
      schedule(partial, true);
    },
    [applyLocally, schedule],
  );

  return { localData, autosave, handleChange, handleImmediate };
}
