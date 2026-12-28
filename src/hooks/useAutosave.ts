"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FLUSH_BEFORE_LOGOUT_EVENT, type FlushBeforeLogoutDetail } from "@/hooks/useAutoLogout";
import { useToastStore } from "@/stores/toast-store";
import { ApiError, type SendOptions } from "@/lib/api/client";
import { isApiErrorCode } from "@/lib/api/error-codes";
import { errorMessage } from "@/lib/api/error-message";

export type SaveStatus = "idle" | "unsaved" | "saving" | "saved" | "error";

const DEBOUNCE_MS = 1500;
const SAVED_VISIBLE_MS = 2000;
/** Retries after leaving the page with a failed save, about 37 s in all. */
const RETRY_AFTER_LEAVE_MS = [2000, 5000, 10000, 20000];
const LOST_TOAST_MS = 30_000;
/** Retries of a failed save while the page is open, then every 30 s. */
const RETRY_WHILE_OPEN_MS = [5000, 10000, 20000, 30000];
/**
 * A save that has not been answered by then counts as failed, and the retries
 * take over. A retry says what the failed save sent (`tried`),
 * so a save that did land is not counted twice.
 */
export const SAVE_TIMEOUT_MS = 20_000;

interface AutosaveOptions<P> {
  /** Persists one batched patch, sent as `send` says. Rejects on failure. */
  save: (patch: P, send: SendOptions) => Promise<unknown>;
  /** Combines an older patch with a newer one (newer wins). */
  merge: (older: P, newer: P) => P;
  /** Top-level keys a patch touches (to protect them from server refreshes). */
  keysOf: (patch: P) => string[];
  /** Shown if changes still cannot be saved after leaving the page. */
  lostMessage: string;
  /**
   * A refusal that names one key (refusedKey) drops only that key, and the
   * rest is saved. `without` takes the key
   * out of a patch (null when nothing is left), `reload` shows the stored
   * value again, and `message` follows the reason in a toast. Without this,
   * every refusal keeps the whole patch.
   */
  keyRefusal?: KeyRefusal<P>;
}

export interface KeyRefusal<P> {
  without: (patch: P, key: string) => P | null;
  reload: (key: string) => void;
  message: string;
}

export interface Autosave<P> {
  status: SaveStatus;
  /** Queue a change; saved after a short pause, or at once with `immediate`. */
  schedule: (patch: P, immediate?: boolean) => void;
  /** Save everything queued now. Resolves false if the save failed. */
  flush: (send?: SendOptions) => Promise<boolean>;
  /** Keys with local changes not yet confirmed by the server. */
  dirtyKeys: () => Set<string>;
  /** What the last failed save was rejected with, while the status is "error". */
  failure: unknown;
}

/**
 * Debounced autosave shared by the character sheet and the session editor.
 *  - One save in flight at a time; changes made meanwhile are batched.
 *  - A failed save is put back in the queue (newer changes win) and the status
 *    turns "error" until a retry succeeds: nothing is dropped silently. A
 *    refusal that names one key drops that key only, says so in a toast and
 *    saves the rest at once (keyRefusal).
 *  - The browser warns before closing the tab with unsaved changes, and the
 *    queue is flushed when the component unmounts (in-app navigation). If that
 *    save fails it is retried for a while, and if it never lands an error
 *    toast says so: the status pill is gone with the page.
 */
/**
 * A save the server refused for good: the same
 * patch is refused again however often it is sent. 401 (signed out) and
 * network errors are not final: they can succeed later.
 */
const FINAL_STATUSES = new Set([400, 404, 413]);
export function isFinalRejection(err: unknown): boolean {
  return err instanceof ApiError && FINAL_STATUSES.has(err.status);
}

/**
 * The top-level key a final refusal with a code names in `params.field`
 * (invalidDataField, fieldTooLarge), read up to the first "." or "[" of a path
 * such as "npcs[2].status". Null for every other failure.
 */
export function refusedKey(err: unknown): string | null {
  if (!(err instanceof ApiError) || !isFinalRejection(err)) return null;
  const { code, params } = err.data ?? {};
  const field = params?.field;
  if (!isApiErrorCode(code) || typeof field !== "string") return null;
  const key = field.split(/[.[]/, 1)[0];
  return key === "" ? null : key;
}

export function useAutosave<P>({ save, merge, keysOf, lostMessage, keyRefusal }: AutosaveOptions<P>): Autosave<P> {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const pendingRef = useRef<P | null>(null);
  const inFlightRef = useRef<{ patch: P; promise: Promise<boolean> } | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const failedRef = useRef(false);
  // Why the last save failed: the pill used to say only "Save failed",
  // also when the user was signed out and no retry could succeed.
  const [failure, setFailure] = useState<unknown>(null);
  const failureRef = useRef<unknown>(null);
  const retryCountRef = useRef(0);
  const optionsRef = useRef({ save, merge, keysOf, lostMessage, keyRefusal });
  useEffect(() => {
    optionsRef.current = { save, merge, keysOf, lostMessage, keyRefusal };
  }, [save, merge, keysOf, lostMessage, keyRefusal]);

  // The key a refusal names is taken out of the refused patch, which goes
  // back in the queue without it. Returns false, and changes nothing, when
  // the refusal names no key or the patch does not hold it.
  const dropRefusedKey = useCallback((patch: P, err: unknown): boolean => {
    const { keyRefusal: refusal, keysOf: doKeys, merge: doMerge } = optionsRef.current;
    const key = refusedKey(err);
    if (!refusal || key === null) return false;
    const holdsKey = (p: P): boolean => {
      const rest = refusal.without(p, key);
      return doKeys(p).length > (rest === null ? 0 : doKeys(rest).length);
    };
    if (!holdsKey(patch)) return false;
    const rest = refusal.without(patch, key);
    const newer = pendingRef.current;
    pendingRef.current = rest === null ? newer : newer === null ? rest : doMerge(rest, newer);
    // A newer change of the key, made while the save ran, is sent as it is.
    if (newer === null || !holdsKey(newer)) refusal.reload(key);
    useToastStore.getState().addToast(`${errorMessage(err)} ${refusal.message}`, "error");
    return true;
  }, []);

  const flush = useCallback(async (send: SendOptions = {}): Promise<boolean> => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    // Wait for the save already running; its changes must land first. Another
    // flush may start a save while this one waits (it then answered
    // "saved" with that save still running, so a lock could land first), so
    // wait until none is running.
    while (inFlightRef.current) await inFlightRef.current.promise;
    // A dropped key was not saved, so the flush answers false (a lock or a
    // sign-out waiting on it does not go ahead), also when the rest lands.
    let dropped = false;
    for (;;) {
      const patch = pendingRef.current;
      if (patch === null) return !failedRef.current && !dropped;
      pendingRef.current = null;

      const { save: doSave, merge: doMerge } = optionsRef.current;
      setStatus("saving");
      let rejectedWith: unknown = null;
      const promise = doSave(patch, { ...send, timeoutMs: SAVE_TIMEOUT_MS }).then(
        () => true,
        (err: unknown) => {
          rejectedWith = err;
          return false;
        },
      );
      inFlightRef.current = { patch, promise };
      const ok = await promise;
      inFlightRef.current = null;

      if (!ok && dropRefusedKey(patch, rejectedWith)) {
        dropped = true;
        // The rest of the patch was never saved: send it at once.
        if (pendingRef.current !== null) continue;
        setFailure(null);
        failureRef.current = null;
        failedRef.current = false;
        retryCountRef.current = 0;
        setStatus("idle");
        return false;
      }

      setFailure(ok ? null : rejectedWith);
      failureRef.current = ok ? null : rejectedWith;
      if (ok) {
        failedRef.current = false;
        retryCountRef.current = 0;
        if (pendingRef.current === null) {
          setStatus("saved");
          // "Saved" is shown briefly, then the indicator goes quiet.
          setTimeout(() => setStatus((s) => (s === "saved" ? "idle" : s)), SAVED_VISIBLE_MS);
        } else {
          setStatus("unsaved");
        }
      } else {
        failedRef.current = true;
        pendingRef.current = pendingRef.current === null ? patch : doMerge(patch, pendingRef.current);
        setStatus("error");
      }
      return ok && !dropped;
    }
  }, [dropRefusedKey]);

  const schedule = useCallback(
    (patch: P, immediate = false) => {
      const { merge: doMerge } = optionsRef.current;
      pendingRef.current = pendingRef.current === null ? patch : doMerge(pendingRef.current, patch);
      setStatus("unsaved");
      if (timerRef.current) clearTimeout(timerRef.current);
      if (immediate) {
        void flush();
      } else {
        timerRef.current = setTimeout(() => void flush(), DEBOUNCE_MS);
      }
    },
    [flush],
  );

  const dirtyKeys = useCallback((): Set<string> => {
    const { keysOf: doKeys } = optionsRef.current;
    const keys = new Set<string>();
    if (pendingRef.current !== null) doKeys(pendingRef.current).forEach((k) => keys.add(k));
    if (inFlightRef.current) doKeys(inFlightRef.current.patch).forEach((k) => keys.add(k));
    return keys;
  }, []);

  // A failed save tries again by itself: a 502 during a restart or a
  // dropped signal must not leave the change unsaved until someone presses
  // Retry. Each new failure sets "error" again and schedules the next try.
  // A final refusal is not retried: the change, the reason and Retry stay.
  useEffect(() => {
    if (status !== "error" || isFinalRejection(failure)) return;
    const delay = RETRY_WHILE_OPEN_MS[Math.min(retryCountRef.current, RETRY_WHILE_OPEN_MS.length - 1)];
    const id = setTimeout(() => {
      retryCountRef.current += 1;
      void flush();
    }, delay);
    return () => clearTimeout(id);
  }, [status, flush, failure]);

  // Back online: save what failed at once instead of waiting for the timer.
  useEffect(() => {
    const onOnline = () => {
      if (failedRef.current && !isFinalRejection(failureRef.current)) void flush();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [flush]);

  // The page is hidden (the phone is locked, another app or tab comes up): save
  // at once instead of after the pause. A hidden page may be thrown
  // away without any further event, and what was typed in the last 1.5 s with it.
  // The save is sent with keepalive, so it is not cut off when the tab closes or
  // the phone freezes the page while it is under way.
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden" && pendingRef.current !== null) void flush({ keepalive: true });
    };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", onHidden);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", onHidden);
    };
  }, [flush]);

  // The idle sign-out asks open editors to save first.
  useEffect(() => {
    // The sign-out waits for this save (signOutAfterSaving).
    const onFlushRequest = (e: Event) => {
      const saving = flush();
      if (e instanceof CustomEvent) (e.detail as FlushBeforeLogoutDetail | null)?.saves.push(saving);
    };
    window.addEventListener(FLUSH_BEFORE_LOGOUT_EVENT, onFlushRequest);
    return () => window.removeEventListener(FLUSH_BEFORE_LOGOUT_EVENT, onFlushRequest);
  }, [flush]);

  useEffect(() => {
    function onBeforeUnload(e: BeforeUnloadEvent) {
      if (pendingRef.current !== null || inFlightRef.current || failedRef.current) e.preventDefault();
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      // Leaving the page inside the app: save what is queued. The mutation
      // lives in the QueryClient, so it completes (and can be retried) after
      // the unmount.
      void (async () => {
        if (await flush()) return;
        for (const ms of RETRY_AFTER_LEAVE_MS) {
          if (isFinalRejection(failureRef.current)) break;
          await new Promise((resolve) => setTimeout(resolve, ms));
          if (await flush()) return;
        }
        useToastStore.getState().addToast(optionsRef.current.lostMessage, "error", LOST_TOAST_MS);
      })();
    };
  }, [flush]);

  return { status, schedule, flush, dirtyKeys, failure };
}
