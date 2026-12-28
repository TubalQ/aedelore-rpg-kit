"use client";

import { SaveStatusPill } from "@/components/ui/save-status";
import { RefreshFailed } from "@/components/ui/refresh-failed";
import { useSessionEditor } from "@/hooks/useSessionEditor";
import { SessionPanel } from "./plan/session-panel";
import { PlanView } from "./plan/plan-view";
import { PlayView } from "./play/play-view";
import { SessionEditorHeader } from "./session-editor-header";
import { SessionModeToggle } from "./session-mode-toggle";
import { SessionDrawer } from "./session-drawer";
import { VisibilityRosterProvider } from "./cards/visibility-roster";
import { useT } from "@/lib/i18n";
import { loadErrorMessage } from "@/lib/api/error-message";
import type { CharacterRef } from "@/lib/schemas/session";

const NO_CHARACTERS: readonly CharacterRef[] = [];

interface SessionEditorProps {
  sessionId: number;
}

export function SessionEditor({ sessionId }: SessionEditorProps) {
  const { t } = useT();
  const {
    session, isLoading, error, campaignId, campaignName, campaignCharacters, isDm, isCatalog, backHref,
    mode, setMode, sessionTab, setSessionTab, drawerRef, closeDrawer,
    localData, localMeta, autosave, flushSave, flushThenNavigate, updateData, updateMeta, giving,
    state, handleStart, startPending, handleLock, handleUnlock, lockPending, unlockPending,
  } = useSessionEditor(sessionId);

  if (isLoading) return <p className="text-text-muted">{t("session.loading")}</p>;
  // A failed refresh keeps the editor and its unsaved edits.
  if (error && !session) return <p className="text-accent-red">{loadErrorMessage(error, "session.loadError", "session.notFound")}</p>;
  if (!session) return <p className="text-accent-red">{t("session.notFound")}</p>;
  if (!localData || !state) return <p className="text-text-muted">{t("session.loading")}</p>;

  const isLocked = state === "locked";

  return (
    <VisibilityRosterProvider characters={campaignCharacters ?? NO_CHARACTERS}>
      <div className="space-y-4">
        <RefreshFailed error={error} />
        <SaveStatusPill status={autosave.status} onRetry={() => void flushSave()} error={autosave.failure} />
        <SessionEditorHeader
          campaignName={campaignName}
          sessionNumber={session.sessionNumber}
          title={localMeta.title}
          state={state}
          isCatalog={isCatalog}
          startPending={startPending}
          lockPending={lockPending}
          unlockPending={unlockPending}
          onBack={() => flushThenNavigate(backHref)}
          onStart={handleStart}
          onLock={handleLock}
          onUnlock={handleUnlock}
        />

        {/* A ready campaign is never played: planning only. */}
        {!isLocked && !isCatalog && (
          <SessionModeToggle mode={mode} onMode={setMode} onOpenSession={() => setSessionTab("prep")} />
        )}

        {mode === "play" && sessionTab && (
          <SessionDrawer drawerRef={drawerRef} onClose={closeDrawer}>
            <SessionPanel
              sessionNumber={session.sessionNumber}
              state={state}
              data={localData}
              meta={localMeta}
              disabled={isLocked}
              tab={sessionTab}
              onTab={setSessionTab}
              onDataChange={updateData}
              onMetaChange={updateMeta}
              onClose={closeDrawer}
            />
          </SessionDrawer>
        )}

        {mode === "prep" ? (
          <PlanView
            campaignId={campaignId}
            sessionNumber={session.sessionNumber}
            state={state}
            data={localData}
            meta={localMeta}
            disabled={isLocked}
            onDataChange={updateData}
            onMetaChange={updateMeta}
          />
        ) : (
          <PlayView
            campaignId={campaignId}
            data={localData}
            characters={campaignCharacters ?? []}
            isDm={isDm}
            disabled={isLocked}
            onDataChange={updateData}
            onGive={giving.give}
            onTakeBack={giving.takeBack}
          />
        )}
      </div>
    </VisibilityRosterProvider>
  );
}
