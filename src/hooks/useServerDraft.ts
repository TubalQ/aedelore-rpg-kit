"use client";

import { useCallback, useState } from "react";
import { draftDiffers, draftTakesServerCopy } from "@/lib/admin/draft";
import { useBeforeUnload } from "@/hooks/useBeforeUnload";

/** Which server version a copy is (a row's updatedAt; null for "no row yet"), or undefined when it is not known. */
export type DraftStamp = string | null | undefined;

export interface ServerDraft<D> {
  /** The editable copy; null until the server data has loaded. */
  draft: D | null;
  setDraft: (next: D) => void;
  /** The draft differs from what it was taken from or last saved as. */
  dirty: boolean;
  /** A newer server copy arrived while the draft was dirty, and was not taken. */
  newerOnServer: boolean;
  /** Replaces the draft with the newer server copy (the local changes go). */
  loadNewer: () => void;
  /** Drops the local changes: the draft goes back to the newest server copy it has. */
  discard: () => void;
  /** Call when `sent` was saved, with the version the server gave it: it is the draft's base from now on. */
  markSaved: (sent: D, stamp?: DraftStamp) => void;
  /** The server version the draft's base is (from `stampOf`, or what markSaved was given). */
  baseStamp: DraftStamp;
  /** Changes when the draft is replaced from the server (key for editors that keep their own rows). */
  version: number;
}

/**
 * An admin page's editable copy of server data: a refetch replaces
 * it only while nothing is being edited, and closing the tab with unsaved
 * changes asks first. `toDraft` must return a fresh copy on every call.
 * `stampOf` reads the version of a server copy, so that a save can say which
 * version it was edited from (baseStamp).
 */
export function useServerDraft<S, D>(
  data: S | undefined,
  toDraft: (server: S) => D,
  stampOf?: (server: S) => DraftStamp,
): ServerDraft<D> {
  const [draft, setDraftState] = useState<D | null>(null);
  const [base, setBase] = useState<D | null>(null);
  const [baseStamp, setBaseStamp] = useState<DraftStamp>(undefined);
  const [synced, setSynced] = useState<S | undefined>(undefined);
  const [newer, setNewer] = useState<S | undefined>(undefined);
  const [version, setVersion] = useState(0);

  const take = (server: S): void => {
    setDraftState(toDraft(server));
    setBase(toDraft(server));
    setBaseStamp(stampOf?.(server));
    setNewer(undefined);
    setVersion((v) => v + 1);
  };

  // Done during render (React's pattern for state derived from a changing prop).
  if (data !== undefined && data !== synced) {
    setSynced(data);
    if (draftTakesServerCopy(draft, base, toDraft(data))) take(data);
    else setNewer(data);
  }

  const dirty = draft !== null && base !== null && draftDiffers(draft, base);
  useBeforeUnload(dirty);

  const setDraft = useCallback((next: D) => setDraftState(next), []);
  const markSaved = useCallback((sent: D, stamp?: DraftStamp) => {
    setBase(sent);
    setBaseStamp(stamp);
  }, []);
  const loadNewer = (): void => {
    if (newer !== undefined) take(newer);
  };
  const discard = (): void => {
    const latest = newer ?? synced;
    if (latest !== undefined) take(latest);
  };

  return { draft, setDraft, dirty, newerOnServer: newer !== undefined, loadNewer, discard, markSaved, baseStamp, version };
}
