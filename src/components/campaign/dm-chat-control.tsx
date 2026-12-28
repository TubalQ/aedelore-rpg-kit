"use client";

import { MessageCircle } from "lucide-react";
import { useChatSummary, useSetChatPaused } from "@/hooks/useChat";
import { loadErrorMessage } from "@/lib/api/error-message";
import { useT } from "@/lib/i18n";

/**
 * The DM pauses the campaign chat or turns it back on. While it is paused
 * the players do not see the chat at all; the DM still reads and writes,
 * and the players see that when it is back on.
 */
export function DmChatControl({ campaignId }: { campaignId: number }) {
  const { t } = useT();
  const { data: summary, error, isLoading, refetch } = useChatSummary(campaignId);
  const control = useSetChatPaused(campaignId);
  const paused = summary?.paused ?? false;
  const busy = control.isPending || isLoading || !summary;

  return (
    <section className="rounded-lg border border-border bg-bg-surface p-4 space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-text-base">
        <MessageCircle size={16} aria-hidden="true" className={paused ? "text-text-faint" : "text-accent-gold"} />
        {t("campaign.chat")}
      </h2>
      <p className="text-xs text-text-muted">{t("campaign.chatHint")}</p>
      {error && !summary ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-accent-red">{loadErrorMessage(error, "chat.loadError", "campaign.notFound")}</p>
          <button type="button" onClick={() => void refetch()} className="min-h-9 rounded border border-border px-3 text-xs text-text-muted hover:text-text-base">
            {t("common.retry")}
          </button>
        </div>
      ) : (
        <p className={`text-sm ${paused ? "text-text-muted" : "text-accent-gold"}`} role="status">
          {isLoading ? t("steal.loading") : paused ? t("campaign.chatIsPaused") : t("campaign.chatIsOn")}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => control.mutate(!paused)}
          className={`inline-flex min-h-9 items-center rounded border px-3 text-xs disabled:opacity-60 ${
            paused
              ? "border-accent-gold/40 bg-accent-gold/10 text-accent-gold hover:bg-accent-gold/20"
              : "border-border text-text-muted hover:border-accent-red/50 hover:text-accent-red"
          }`}
        >
          {paused ? t("campaign.chatResume") : t("campaign.chatPause")}
        </button>
      </div>
    </section>
  );
}
