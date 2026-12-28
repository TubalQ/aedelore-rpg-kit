"use client";

import { useCallback, useEffect, useRef } from "react";
import { pickKeys, sessionBaseAfterSave, withSessionBase } from "@/lib/session/merge";
import type { SessionData, UpdateSessionInput } from "@/lib/schemas/session";
import type { SavedSessionRow } from "@/hooks/useSessions";

type Rec = Record<string, unknown>;

/**
 * The session editor's bases. Every save of a data key carries the
 * key as it was when the editor started changing it, so the server can merge
 * the save with what the MCP or another tab wrote meanwhile instead of
 * replacing it (lib/session/merge.ts).
 */
export function useSessionBases(localData: SessionData | null, onConflict: (keys: string[]) => void) {
  const baseRef = useRef<Rec>({});
  // Keys changed since the running save started: they keep a base afterwards.
  const touchedRef = useRef<Set<string>>(new Set());
  // What a failed save tried to write: it may have landed with only its answer lost.
  const triedRef = useRef<Rec>({});

  // The base is recorded at once, from the data last rendered: that is the
  // value the change started from. (React runs pending effects before it
  // handles the next click.)
  const renderedRef = useRef<SessionData | null>(null);
  useEffect(() => {
    renderedRef.current = localData;
  }, [localData]);

  /** Call for every local change of data keys, before it is queued for saving. */
  const record = useCallback((patch: Partial<SessionData>) => {
    if (renderedRef.current) baseRef.current = withSessionBase(baseRef.current, renderedRef.current as Rec, patch);
    for (const key of Object.keys(patch)) touchedRef.current.add(key);
  }, []);

  /** Saves a patch with its bases and keeps the bases right for the next save. */
  const saveWithBase = useCallback(
    async (patch: Rec, send: (input: UpdateSessionInput) => Promise<SavedSessionRow>): Promise<SavedSessionRow> => {
      const data = patch.data as Rec | undefined;
      if (!data) return send(patch);
      touchedRef.current = new Set();
      let row: SavedSessionRow;
      try {
        const tried = pickKeys(triedRef.current, data);
        row = await send({ ...patch, base: pickKeys(baseRef.current, data), ...(Object.keys(tried).length > 0 ? { tried } : {}) });
      } catch (err) {
        triedRef.current = { ...triedRef.current, ...data };
        throw err;
      }
      triedRef.current = Object.fromEntries(Object.entries(triedRef.current).filter(([k]) => !(k in data)));
      const conflicts = row.conflicts ?? [];
      baseRef.current = sessionBaseAfterSave(baseRef.current, data, row.data as Rec, touchedRef.current, conflicts, row.merged ?? []);
      if (conflicts.length > 0) onConflict(conflicts);
      return row;
    },
    [onConflict],
  );

  /** A data key the server refused and the editor dropped: it needs no base, and its failed save landed nowhere. */
  const forget = useCallback((key: string) => {
    const { [key]: _base, ...base } = baseRef.current;
    baseRef.current = base;
    const { [key]: _tried, ...tried } = triedRef.current;
    triedRef.current = tried;
  }, []);

  return { record, saveWithBase, forget };
}
