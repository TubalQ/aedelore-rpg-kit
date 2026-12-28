"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "@/lib/api/client";
import { saveErrorMessage } from "@/lib/system-admin/editor-values";
import { KIND_SOURCES_KEY } from "@/hooks/useKindSources";
import { kindHistoryKey } from "@/hooks/useKindHistory";
import type { DraftStamp } from "@/hooks/useServerDraft";
import type { ApiErrorCode } from "@/lib/api/error-codes";

/** What a save or a restore of a kind answers. */
interface SaveAnswer {
  warnings?: string[];
  /** The saved version, which the next save says it was edited from. */
  updatedAt?: string;
}

const CHANGED: ApiErrorCode = "systemDataChanged";

/**
 * Saves one kind of the game system editor, or puts an earlier version of it
 * back, and reports the server's warnings or the error. Both send the version
 * the draft was loaded as (`expectedUpdatedAt`), so a save over someone
 * else's newer one is refused (409 systemDataChanged); the newer copy is then
 * fetched, and the editor offers to load it.
 */
export function useKindSave({
  kind,
  expectedUpdatedAt,
  markSaved,
  discard,
  onSaved,
  onRestored,
  onError,
}: {
  kind: string;
  expectedUpdatedAt: DraftStamp;
  markSaved: (sent: unknown, stamp?: DraftStamp) => void;
  /** Drops the draft's unsaved changes, so the restored version replaces it when it arrives. */
  discard: () => void;
  onSaved: (warnings: string[]) => void;
  onRestored: (warnings: string[]) => void;
  onError: (msg: string) => void;
}): { saving: boolean; save: (sent: unknown) => Promise<void>; restore: (versionId: number) => Promise<void> } {
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);

  /** Sends a save or restore; `done` runs before the copies are fetched again. Null when it failed (shown with onError). */
  async function send(request: () => Promise<SaveAnswer>, done: (res: SaveAnswer) => void): Promise<SaveAnswer | null> {
    setSaving(true);
    try {
      const res = await request();
      done(res);
      // The cached copy is now stale. Without this, leaving and coming back
      // within the stale time showed the old values, and the next save wrote
      // them back over this one.
      await qc.invalidateQueries({ queryKey: ["sa", kind] });
      void qc.invalidateQueries({ queryKey: ["sa-source", kind] });
      // The kind has a valid row now: it no longer plays on the seed.
      void qc.invalidateQueries({ queryKey: KIND_SOURCES_KEY });
      // The value it replaced is in the history now.
      void qc.invalidateQueries({ queryKey: kindHistoryKey(kind) });
      return res;
    } catch (e) {
      // Saved by someone else since the draft was loaded: fetch that copy.
      if (e instanceof ApiError && e.data.code === CHANGED) void qc.invalidateQueries({ queryKey: ["sa", kind] });
      onError(saveErrorMessage(e));
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function save(sent: unknown): Promise<void> {
    const res = await send(
      () => api<SaveAnswer>(`/api/system-admin/${kind}`, { method: "PUT", body: { data: sent, expectedUpdatedAt } }),
      (answer) => markSaved(sent, answer.updatedAt),
    );
    if (res) onSaved(res.warnings ?? []);
  }

  async function restore(versionId: number): Promise<void> {
    const res = await send(
      () => api<SaveAnswer>(`/api/system-admin/${kind}/restore`, { method: "POST", body: { versionId, expectedUpdatedAt } }),
      () => discard(),
    );
    if (res) onRestored(res.warnings ?? []);
  }

  return { saving, save, restore };
}
