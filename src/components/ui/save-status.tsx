"use client";

import { AlertTriangle, Check, Loader2, WifiOff } from "lucide-react";
import { useT } from "@/lib/i18n";
import type { SaveStatus } from "@/hooks/useAutosave";
import { cn } from "@/lib/utils/cn";
import { ApiError } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/error-message";
import { useIsOnline } from "@/hooks/useIsOnline";

/**
 * Why a save was refused, when the server said so. A dropped
 * connection or a server error has no reason to show: the retry handles it.
 */
function refusal(error: unknown, signedOut: string): string | null {
  if (!(error instanceof ApiError) || error.status < 400 || error.status >= 500) return null;
  return error.status === 401 ? signedOut : errorMessage(error);
}

/**
 * Autosave state in a small fixed pill, visible wherever the user has
 * scrolled. "Saved" shows briefly (see useAutosave); a failed save stays with a
 * retry, and with the reason when the server refused it (`error`). Offline,
 * React Query holds the save until the connection is back: the pill says it
 * waits for the connection instead of "Saving" for as long as that takes.
 */
export function SaveStatusPill({ status, onRetry, error }: { status: SaveStatus; onRetry: () => void; error?: unknown }) {
  const { t } = useT();
  const online = useIsOnline();
  if (status === "idle") return null;
  const reason = status === "error" ? refusal(error, t("autosave.signedOut")) : null;
  const waiting = !online && status !== "saved" && !reason;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "fixed bottom-4 left-4 z-40 flex items-center gap-2 border bg-bg-elevated px-3 py-1.5 text-xs shadow-lg",
        // With a reason the text wraps: a box instead of the pill.
        reason ? "max-w-[min(22rem,calc(100vw-2rem))] rounded-lg" : "rounded-full",
        status === "error" && !waiting ? "border-accent-red/60 text-text-base" : "border-border text-text-muted",
      )}
    >
      {waiting ? (
        <>
          <WifiOff size={13} className="shrink-0" aria-hidden="true" />
          <span>{t("autosave.waitingForConnection")}</span>
        </>
      ) : status === "error" ? (
        <>
          <AlertTriangle size={13} className="shrink-0 text-accent-red" aria-hidden="true" />
          <span>{reason ? `${t("common.saveFailed")}: ${reason}` : t("common.saveFailed")}</span>
          <button
            type="button"
            onClick={onRetry}
            className="-my-1 shrink-0 rounded-full px-2 py-1 font-semibold text-accent-gold hover:bg-accent-gold/10"
          >
            {t("common.retry")}
          </button>
        </>
      ) : status === "saved" ? (
        <>
          <Check size={13} className="text-accent-green" aria-hidden="true" />
          <span>{t("common.saved")}</span>
        </>
      ) : (
        <>
          <Loader2 size={13} className="animate-spin" aria-hidden="true" />
          <span>{status === "saving" ? t("common.saving") : t("common.unsaved")}</span>
        </>
      )}
    </div>
  );
}
