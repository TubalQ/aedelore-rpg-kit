"use client";

import { useId, useRef, useState } from "react";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { useT } from "@/lib/i18n";

interface RemovePlayerDialogProps {
  name: string;
  /** Whether the campaign has a code to replace; closed invitations stay closed. */
  hasShareCode: boolean;
  pending: boolean;
  onRemove: (newCode: boolean) => void;
  onClose: () => void;
}

/**
 * Asks before the DM removes a player, and offers a new code with it, not
 * ticked from the start: a new code means everyone who has not joined yet
 * needs it, so the DM chooses it. Only the DM sees the code, so a new one
 * keeps the removed player from coming back on another account.
 */
export function RemovePlayerDialog({ name, hasShareCode, pending, onRemove, onClose }: RemovePlayerDialogProps) {
  const { t } = useT();
  const [newCode, setNewCode] = useState(false);
  const dialog = useRef<HTMLFormElement>(null);
  const titleId = useId();
  useDialogFocus(dialog, true, onClose);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    onRemove(hasShareCode && newCode);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <form
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="flex w-full max-w-md flex-col gap-4 rounded-t-2xl border border-border bg-bg-surface p-5 sm:rounded-2xl"
      >
        <h2 id={titleId} className="font-display text-xl font-bold text-text-base break-words">
          {t("campaign.removePlayerTitle", { name })}
        </h2>
        <p className="text-sm text-text-muted">{t("campaign.removePlayerHint")}</p>
        {hasShareCode && (
          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-bg-base p-3">
            <input
              type="checkbox"
              checked={newCode}
              onChange={(e) => setNewCode(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent-gold)]"
            />
            <span className="flex flex-col gap-1">
              <span className="text-sm text-text-base">{t("campaign.removePlayerNewCode")}</span>
              <span className="text-xs text-text-muted">{t("campaign.removePlayerNewCodeHint")}</span>
            </span>
          </label>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} data-autofocus className="min-h-11 rounded-lg px-4 text-sm text-text-muted hover:text-text-base">
            {t("common.cancel")}
          </button>
          <button
            type="submit"
            disabled={pending}
            className="min-h-11 rounded-lg border border-accent-red/50 px-4 text-sm font-semibold text-accent-red hover:bg-accent-red/15 disabled:opacity-50"
          >
            {t("campaign.removePlayer")}
          </button>
        </div>
      </form>
    </div>
  );
}
