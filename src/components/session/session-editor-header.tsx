"use client";

import { useT } from "@/lib/i18n";
import type { SessionState } from "@/lib/schemas/session";
import { SessionStateBadge } from "./session-state-badge";

interface SessionEditorHeaderProps {
  campaignName: string | undefined;
  sessionNumber: number;
  title: string;
  state: SessionState;
  /** A session of a ready campaign: never started or locked. */
  isCatalog?: boolean;
  startPending: boolean;
  lockPending: boolean;
  unlockPending: boolean;
  onBack: () => void;
  onStart: () => void;
  onLock: () => void;
  onUnlock: () => void;
}

/** The editor's header bar: back to the campaign, the session's name and state, start, lock and unlock. */
export function SessionEditorHeader({
  campaignName, sessionNumber, title, state, isCatalog = false, startPending, lockPending, unlockPending, onBack, onStart, onLock, onUnlock,
}: SessionEditorHeaderProps) {
  const { t } = useT();
  const isLocked = state === "locked";
  return (
    <div className="flex items-center justify-between flex-wrap gap-2">
      <div className="flex items-center gap-3">
        <button
          onClick={onBack}
          className="max-w-[45vw] truncate text-text-muted hover:text-text-base text-sm sm:max-w-xs pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:inline-flex pointer-coarse:items-center pointer-coarse:justify-center"
        >
          {campaignName ? `← ${campaignName}` : t("common.back")}
        </button>
        <span className="text-text-faint" aria-hidden="true">/</span>
        <h1 className="text-xl font-bold text-text-base">
          {t("session.sessionN", { n: sessionNumber })}
          {title && (
            <span className="ml-2 font-normal text-text-muted">{title}</span>
          )}
        </h1>
        <SessionStateBadge state={state} />
      </div>
      {!isCatalog && (
        <div className="flex items-center gap-3">
          {state === "planned" && (
            <button
              onClick={onStart}
              disabled={startPending}
              title={t("session.startHint")}
              className="rounded-lg border border-accent-gold px-3 py-1.5 text-sm text-accent-gold hover:bg-accent-gold/10 disabled:opacity-50"
            >
              {t("session.startSession")}
            </button>
          )}
          {isLocked ? (
            <button
              onClick={onUnlock}
              disabled={unlockPending}
              className="rounded-lg border border-accent-gold px-3 py-1.5 text-sm text-accent-gold hover:bg-accent-gold/10 disabled:opacity-50"
            >
              {t("session.unlockSession")}
            </button>
          ) : (
            <button
              onClick={onLock}
              disabled={lockPending}
              className="rounded-lg bg-accent-gold px-3 py-1.5 text-sm font-semibold text-bg-base hover:bg-accent-gold/80 disabled:opacity-50"
            >
              {t("session.lockSession")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
