"use client";

import { useStealAction, useStealView } from "@/hooks/useSteal";
import { useT } from "@/lib/i18n";

/**
 * "Someone has tried to steal from you": failed tries against the
 * character that its owner has not marked as read. Never who: only the DM's
 * log says that.
 */
export function StealNotice({ characterId, enabled }: { characterId: number; enabled: boolean }) {
  const { t } = useT();
  const { data } = useStealView(characterId, enabled);
  const seen = useStealAction(characterId);
  const count = data?.noticed ?? 0;
  if (!enabled || count === 0) return null;
  return (
    <div role="status" className="mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent-red/40 bg-accent-red/10 px-3 py-2 text-sm text-text-base">
      <span>{count > 1 ? t("steal.noticedMany", { count }) : t("steal.noticed")}</span>
      <button
        type="button"
        disabled={seen.isPending}
        onClick={() => seen.mutate({ action: "seen" })}
        className="min-h-9 rounded-lg border border-border px-3 text-sm text-text-muted hover:text-text-base disabled:opacity-50"
      >
        {t("steal.noticedOk")}
      </button>
    </div>
  );
}
