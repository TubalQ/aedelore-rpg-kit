"use client";

import { Trash2 } from "lucide-react";
import { useToastStore } from "@/stores/toast-store";
import { useT, type TranslationKey } from "@/lib/i18n";

interface ClearLogButtonProps {
  /** The question the DM confirms first. */
  confirmKey: TranslationKey;
  pending: boolean;
  /** Clears the log, answering with what it kept (the theft log keeps failed attempts the target has not seen); a failure toasts by the mutation cache. */
  clear: () => Promise<{ removed: number; kept?: number }>;
}

/** The DM's "Clear log" button for one of the campaign's logs, with a confirm first. */
export function ClearLogButton({ confirmKey, pending, clear }: ClearLogButtonProps) {
  const { t } = useT();
  const addToast = useToastStore((s) => s.addToast);

  function run(): void {
    if (!window.confirm(t(confirmKey))) return;
    clear().then(
      ({ kept = 0 }) => addToast(kept > 0 ? t("campaign.theftLogClearedKept", { kept }) : t("campaign.logCleared"), "success"),
      // The mutation cache toasts the error.
      () => undefined,
    );
  }

  return (
    <button
      type="button"
      onClick={run}
      disabled={pending}
      className="inline-flex min-h-9 items-center gap-1.5 rounded border border-border px-3 text-xs text-text-muted hover:border-accent-red/50 hover:text-accent-red disabled:opacity-50"
    >
      <Trash2 size={12} aria-hidden="true" />
      {t("campaign.clearLog")}
    </button>
  );
}
