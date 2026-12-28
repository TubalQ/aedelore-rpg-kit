"use client";

import { useId, useRef } from "react";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { useT } from "@/lib/i18n";
import { DisplayNameForm } from "./display-name-form";

interface DisplayNameDialogProps {
  onSaved: () => void;
  onClose: () => void;
}

/**
 * Asks for a display name the first time the account creates or joins a
 * campaign, where others start to see it. Render it outside the
 * form that opened it: it has a form of its own.
 */
export function DisplayNameDialog({ onSaved, onClose }: DisplayNameDialogProps) {
  const { t } = useT();
  const dialog = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const hintId = useId();
  useDialogFocus(dialog, true, onClose);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={hintId}
        onClick={(e) => e.stopPropagation()}
        className="flex w-full max-w-md flex-col gap-4 rounded-t-2xl border border-border bg-bg-surface p-5 sm:rounded-2xl"
      >
        <h2 id={titleId} className="font-display text-xl font-bold text-text-base">
          {t("displayName.dialogTitle")}
        </h2>
        <p id={hintId} className="text-sm text-text-muted">
          {t("displayName.dialogHint")}
        </p>
        <DisplayNameForm current={null} submitLabel={t("displayName.saveAndContinue")} onSaved={onSaved} autoFocus>
          <button type="button" onClick={onClose} className="min-h-11 rounded-lg px-4 text-sm text-text-muted hover:text-text-base">
            {t("common.cancel")}
          </button>
        </DisplayNameForm>
      </div>
    </div>
  );
}
