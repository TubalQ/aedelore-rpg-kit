"use client";

import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useAutosave, type KeyRefusal } from "@/hooks/useAutosave";
import { useSessionBases } from "@/hooks/useSessionBases";
import { useToastStore } from "@/stores/toast-store";
import type { SendOptions } from "@/lib/api/client";
import { sessionKey, useSession, useUpdateSession, useLockSession, useStartSession, useUnlockSession } from "@/hooks/useSessions";
import { useCampaign, useCampaignCharacters, useCampaigns } from "@/hooks/useCampaigns";
import { useCampaignLive } from "@/hooks/useCampaignLive";
import { useChatCampaign } from "@/hooks/useChat";
import { useGiveInPlay, type UpdateGiveList } from "@/hooks/useGiveInPlay";
import { sessionState, type SessionData } from "@/lib/schemas/session";
import type { SessionTab } from "@/components/session/plan/session-panel";
import { adoptStashIds } from "@/lib/session/stash-sync";
import { reconcileSessionData, reconcileSessionMeta, sessionPatchKeys, type SessionMeta } from "@/lib/session/reconcile";
import { conflictFields, mergeSessionPatch, metaOf, withoutSessionDataKey, type SessionPatch } from "@/lib/session/editor-patch";
import { useT } from "@/lib/i18n";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { initialEditorMode, type EditorMode } from "@/lib/session/editor-mode";

/** The session editor's state: the local copy, its autosave, the mode and the play drawer. */
export function useSessionEditor(sessionId: number) {
  const { t } = useT();
  const router = useRouter();
  const { data: session, isLoading, error } = useSession(sessionId);
  const campaignId = session?.campaignId ?? 0;
  const updateMutation = useUpdateSession(sessionId, campaignId);
  const lockMutation = useLockSession(sessionId, campaignId);
  const unlockMutation = useUnlockSession(sessionId, campaignId);
  const startMutation = useStartSession(sessionId, campaignId);
  const state = session ? sessionState(session) : null;
  const { data: campaignCharacters } = useCampaignCharacters(campaignId);
  // The header names the campaign, from the list the app already holds.
  const { data: myCampaigns } = useCampaigns();
  const myCampaign = myCampaigns?.find((c) => c.id === campaignId);
  // A ready campaign in the admin's catalog is not in that list: read it
  // on its own. It is never played, so the editor is planning only, with no
  // live updates, chat, start or lock.
  const { data: ownCampaign } = useCampaign(myCampaigns && !myCampaign ? campaignId : 0);
  const isCatalog = ownCampaign?.catalogStatus != null;
  const campaignName = myCampaign?.name ?? ownCampaign?.name;
  // The play view shows the DM's shop and long rest controls to the campaign's DM only.
  const isDm = myCampaign?.role === "dm";
  useCampaignLive(isCatalog ? 0 : campaignId);
  useChatCampaign(isCatalog ? 0 : campaignId);
  const backHref = isCatalog ? `/published-campaigns/${campaignId}?tab=sessions` : `/campaigns/${campaignId}`;

  const [chosenMode, setMode] = useState<EditorMode>("prep");
  const mode: EditorMode = isCatalog ? "prep" : chosenMode;
  // Play mode reaches the session panel (hook, notes, info) as a drawer.
  const [sessionTab, setSessionTab] = useState<SessionTab | null>(null);
  const drawer = useRef<HTMLDivElement>(null);
  const closeDrawer = useCallback(() => setSessionTab(null), []);
  useDialogFocus(drawer, mode === "play" && sessionTab !== null, closeDrawer);
  const [localData, setLocalData] = useState<SessionData | null>(null);
  const [localMeta, setLocalMeta] = useState<SessionMeta>({ title: "", date: "", location: "", gameLocation: "" });

  // Local copies start from the first loaded session (set during render, the
  // React pattern for state initialised from props that arrive later).
  if (session && !localData) {
    setLocalData(session.data);
    setLocalMeta(metaOf(session));
    setMode(initialEditorMode(session.data, session.status === "locked"));
  }

  // A list changed here and elsewhere in a way that cannot be combined is not
  // written: the editor then shows the stored list and says which one.
  const addToast = useToastStore((s) => s.addToast);
  const notifyConflict = useCallback(
    (keys: string[]) => {
      addToast(t("session.conflict", { fields: conflictFields(keys, t) }), "error");
    },
    [addToast, t],
  );
  const { record: recordBase, saveWithBase, forget: forgetBase } = useSessionBases(localData, notifyConflict);

  // A data key the server refused is dropped from the queue (useAutosave):
  // the editor shows the stored value again and fetches the session anew.
  const qc = useQueryClient();
  const sessionRef = useRef(session);
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);
  const reloadKey = useCallback(
    (key: string) => {
      forgetBase(key);
      const stored = sessionRef.current?.data;
      if (stored && key in stored) setLocalData((prev) => (prev ? { ...prev, [key]: stored[key as keyof SessionData] } : prev));
      void qc.invalidateQueries({ queryKey: sessionKey(sessionId) });
    },
    [forgetBase, qc, sessionId],
  );
  const fieldDropped = t("autosave.fieldDropped");
  const keyRefusal = useMemo<KeyRefusal<SessionPatch>>(
    () => ({ without: withoutSessionDataKey, reload: reloadKey, message: fieldDropped }),
    [reloadKey, fieldDropped],
  );

  const autosave = useAutosave<SessionPatch>({
    // New NPCs, places, items and equipment learn the stash entry the server
    // linked them to, so a rename before the next save does not create a
    // second stash entry, and place links learn the id of their place.
    save: useCallback(
      (patch: SessionPatch, send: SendOptions) =>
        saveWithBase(patch, (input) => updateMutation.mutateAsync({ ...input, send })).then((row) => {
          setLocalData((prev) => (prev ? adoptStashIds(prev, row.data) : prev));
          return row;
        }),
      [updateMutation, saveWithBase],
    ),
    merge: mergeSessionPatch,
    keysOf: sessionPatchKeys,
    lostMessage: t("autosave.lostSession"),
    keyRefusal,
  });
  const { schedule: scheduleSave, flush: flushSave, dirtyKeys } = autosave;
  // Every change of data keys goes through here: the base of each key is
  // recorded before the change is queued.
  const scheduleData = useCallback(
    (patch: Partial<SessionData>, immediate = false) => {
      recordBase(patch);
      scheduleSave({ data: patch }, immediate);
    },
    [recordBase, scheduleSave],
  );

  // Server data (the poll, a save response, a window refocus) replaces the
  // local copy for every key without unsaved or in-flight edits. Otherwise a
  // list changed elsewhere (npcs or the event log written by the MCP, stash
  // content edited on the stash page) would be written back in its old form
  // by the next save of that list here.
  const [syncedFrom, setSyncedFrom] = useState<typeof session>(undefined);
  if (session && localData && session !== syncedFrom) {
    setSyncedFrom(session);
    const dirty = dirtyKeys();
    const data = reconcileSessionData(localData, session.data, dirty);
    if (data !== localData) setLocalData(data);
    const meta = reconcileSessionMeta(localMeta, metaOf(session), dirty);
    if (meta !== localMeta) setLocalMeta(meta);
  }

  // Save before in-app navigation; "Back" within the debounce used to drop the
  // last change. A failed save keeps the user here with the retry pill.
  const flushThenNavigate = useCallback(async (href: string) => {
    if (await flushSave()) router.push(href);
  }, [flushSave, router]);

  const updateData = useCallback(
    (patch: Partial<SessionData>, immediate = false) => {
      setLocalData((prev) => (prev ? { ...prev, ...patch } : prev));
      scheduleData(patch, immediate);
    },
    [scheduleData],
  );

  const flushAfterRender = useRef(false);
  // Giving in play changes one list after the server answered: apply it to
  // the latest local copy (the list may have changed meanwhile) and save it.
  const updateGiveList = useCallback<UpdateGiveList>(
    (key, change) => {
      setLocalData((prev) => {
        if (!prev) return prev;
        const next = change(prev[key]);
        if (next === prev[key]) return prev;
        scheduleData({ [key]: next });
        flushAfterRender.current = true;
        return { ...prev, [key]: next };
      });
    },
    [scheduleData],
  );
  // A hand-over is one deliberate act, not typing: save it right after the
  // render that scheduled it, so the players see it at once instead of after
  // the 1.5 s debounce.
  useEffect(() => {
    if (!flushAfterRender.current) return;
    flushAfterRender.current = false;
    void flushSave();
  }, [localData, flushSave]);
  const giving = useGiveInPlay(campaignId, session?.sessionNumber, updateGiveList);

  function updateMeta(field: string, value: string) {
    setLocalMeta((prev) => ({ ...prev, [field]: value }));
    scheduleSave({ [field]: value });
  }

  async function handleLock() {
    // Locking changes what players see and stops editing: confirm, and never
    // lock (and leave) with changes that did not reach the server.
    if (!window.confirm(t("session.lockConfirm"))) return;
    if (!(await flushSave())) return;
    // Stay on the session: it reloads as
    // locked, in Planning like any locked session (no mode switch there).
    lockMutation.mutate(undefined, { onSuccess: () => setMode("prep") });
  }

  function handleUnlock() {
    unlockMutation.mutate();
  }

  function handleStart() {
    if (state === "planned" && !startMutation.isPending) startMutation.mutate();
  }

  // Play mode starts a planned session: the DM is playing it. That covers the
  // mode switch and a session that opens in Play because a scene is in
  // progress. One automatic try per visit to Play, so a failed start does not
  // repeat; the button tries again.
  const { mutate: startSession } = startMutation;
  const autoStartTried = useRef(false);
  useEffect(() => {
    if (mode !== "play") {
      autoStartTried.current = false;
      return;
    }
    if (state !== "planned" || autoStartTried.current) return;
    autoStartTried.current = true;
    startSession();
  }, [mode, state, startSession]);

  return {
    session, isLoading, error, campaignId, campaignName, campaignCharacters, isDm, isCatalog, backHref,
    mode, setMode, sessionTab, setSessionTab, drawerRef: drawer, closeDrawer,
    localData, localMeta, autosave, flushSave, flushThenNavigate, updateData, updateMeta, giving,
    state, handleStart, startPending: startMutation.isPending,
    handleLock, handleUnlock, lockPending: lockMutation.isPending, unlockPending: unlockMutation.isPending,
  };
}
