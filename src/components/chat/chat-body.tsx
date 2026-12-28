"use client";

import { ArrowLeft, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { useChatStore } from "@/stores/chat-store";
import { CHAT_GROUP, type ChatSummary } from "@/lib/schemas/chat";
import { personLabel } from "@/lib/chat/people";
import { ChatConversationList } from "./chat-conversation-list";
import { ChatThread } from "./chat-thread";
import { ChatWhisper } from "./chat-whisper";

interface ChatBodyProps {
  campaignId: number;
  summary: ChatSummary | undefined;
  /** The id of the heading, which names the panel or dialog. */
  titleId: string;
  onClose: () => void;
}

const iconButton =
  "flex min-h-11 min-w-11 items-center justify-center rounded-md text-text-muted hover:bg-bg-elevated hover:text-text-base";

/** What the open chat shows: the conversations, one conversation, or the whisper to several. */
export function ChatBody({ campaignId, summary, titleId, onClose }: ChatBodyProps) {
  const { t } = useT();
  const view = useChatStore((s) => s.view);
  const show = useChatStore((s) => s.show);
  const back = (): void => show({ kind: "list" });

  let title = t("chat.title");
  let detail: string | null = null;
  if (view.kind === "whisper") title = t("chat.whisper");
  if (view.kind === "thread" && view.with === CHAT_GROUP) {
    title = t("chat.group");
    detail = t("chat.groupHint");
  } else if (view.kind === "thread") {
    const label = personLabel(summary?.people.find((p) => p.id === view.with), t);
    title = label.name;
    detail = label.detail;
  }

  return (
    <>
      <div className="flex items-center gap-1 border-b border-border px-2 py-1">
        {view.kind !== "list" && (
          <button type="button" onClick={back} aria-label={t("chat.back")} className={iconButton}>
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
        )}
        <div className="min-w-0 flex-1 px-1">
          <h2 id={titleId} className="truncate font-display text-lg font-bold text-text-base">
            {title}
          </h2>
          {detail && <p className="truncate text-xs text-text-muted">{detail}</p>}
        </div>
        <button type="button" onClick={onClose} aria-label={t("chat.close")} className={iconButton}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      {summary?.paused && (
        <p role="status" className="border-b border-border px-3 py-2 text-xs text-text-muted">
          {t("chat.pausedForPlayers")}
        </p>
      )}
      {!summary ? (
        <p role="alert" className="p-4 text-sm text-accent-red">
          {t("chat.loadError")}
        </p>
      ) : view.kind === "thread" ? (
        <ChatThread key={view.with} campaignId={campaignId} summary={summary} withWho={view.with} />
      ) : view.kind === "whisper" && summary.isDm ? (
        <ChatWhisper campaignId={campaignId} summary={summary} onSent={back} />
      ) : (
        <ChatConversationList summary={summary} onOpen={(w) => show({ kind: "thread", with: w })} onWhisper={() => show({ kind: "whisper" })} />
      )}
    </>
  );
}
