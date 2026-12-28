"use client";

import { Trash2 } from "lucide-react";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils/cn";
import type { ChatMessage, ChatPerson } from "@/lib/schemas/chat";
import { chatTime, personLabel } from "@/lib/chat/people";
import { useRemoveChatMessage } from "@/hooks/useChat";

interface ChatMessageItemProps {
  campaignId: number;
  message: ChatMessage;
  sender: ChatPerson | undefined;
  mine: boolean;
  /** In the group, each message says who wrote it. */
  showSender: boolean;
  canRemove: boolean;
}

/** One message, as plain text (never HTML or markdown), or the note that it was removed. */
export function ChatMessageItem({ campaignId, message, sender, mine, showSender, canRemove }: ChatMessageItemProps) {
  const { t, locale } = useT();
  const remove = useRemoveChatMessage(campaignId);
  const label = mine ? { name: t("chat.you"), detail: null } : personLabel(sender, t);

  return (
    <li className={cn("group flex flex-col", mine ? "items-end" : "items-start")}>
      {showSender && !mine && (
        <span className="px-1 text-xs text-accent-gold">
          {label.name}
          {label.detail && <span className="text-text-muted"> · {label.detail}</span>}
        </span>
      )}
      <div
        className={cn(
          "max-w-[90%] rounded-lg border px-3 py-1.5 text-sm",
          mine ? "border-accent-gold/50 bg-accent-gold/20" : "border-border bg-bg-elevated",
        )}
      >
        {message.removed ? (
          <p className="italic text-text-muted">{t("chat.removed")}</p>
        ) : (
          <p className="whitespace-pre-wrap break-words text-text-base">{message.body}</p>
        )}
      </div>
      <span className="flex items-center gap-1 px-1 text-xs text-text-faint">
        <time dateTime={message.createdAt}>{chatTime(message.createdAt, locale)}</time>
        {canRemove && !message.removed && (
          <button
            type="button"
            onClick={() => {
              if (window.confirm(t("chat.removeConfirm"))) remove.mutate(message.id);
            }}
            disabled={remove.isPending}
            aria-label={t("chat.remove")}
            className="flex items-center justify-center rounded p-1 text-text-faint hover:text-accent-red pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          >
            <Trash2 size={12} aria-hidden="true" />
          </button>
        )}
      </span>
    </li>
  );
}
