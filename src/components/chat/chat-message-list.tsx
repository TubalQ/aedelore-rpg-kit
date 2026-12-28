"use client";

import { useEffect, useRef } from "react";
import { useT } from "@/lib/i18n";
import type { ChatMessage, ChatPerson, ChatSummary } from "@/lib/schemas/chat";
import { ChatMessageItem } from "./chat-message";

interface ChatMessageListProps {
  campaignId: number;
  summary: ChatSummary;
  group: boolean;
  messages: ChatMessage[];
  senders: Map<string, ChatPerson>;
  loading: boolean;
  hasOlder: boolean;
  loadingOlder: boolean;
  onOlder: () => void;
}

/** How close to the bottom (px) counts as reading the newest, so a new message scrolls into view. */
const NEAR_BOTTOM = 80;

/**
 * The conversation's messages, oldest at the top, as a live log for screen
 * readers. A new message scrolls into view when the reader is at the bottom
 * or wrote it; older ones come with "Show older".
 */
export function ChatMessageList({ campaignId, summary, group, messages, senders, loading, hasOlder, loadingOlder, onOlder }: ChatMessageListProps) {
  const { t } = useT();
  const box = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const newest = messages.at(-1);

  useEffect(() => {
    const el = box.current;
    if (!el || !newest) return;
    if (atBottom.current || newest.senderId === summary.me) el.scrollTop = el.scrollHeight;
  }, [newest, summary.me]);

  return (
    <div
      ref={box}
      onScroll={(e) => {
        const el = e.currentTarget;
        atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM;
      }}
      className="min-h-0 flex-1 overflow-y-auto px-3 py-2"
    >
      {hasOlder && (
        <button
          type="button"
          onClick={onOlder}
          disabled={loadingOlder}
          className="mx-auto mb-2 flex min-h-11 items-center rounded-md px-3 text-xs text-accent-gold hover:bg-bg-elevated disabled:opacity-50"
        >
          {loadingOlder ? t("common.loading") : t("chat.loadOlder")}
        </button>
      )}
      <ol role="log" aria-live="polite" aria-label={t("chat.log")} className="space-y-2">
        {messages.map((m) => (
          <ChatMessageItem
            key={m.id}
            campaignId={campaignId}
            message={m}
            sender={senders.get(m.senderId)}
            mine={m.senderId === summary.me}
            showSender={group}
            canRemove={m.senderId === summary.me || (group && summary.isDm)}
          />
        ))}
      </ol>
      {loading && <p className="py-4 text-center text-sm text-text-muted">{t("common.loading")}</p>}
      {!loading && messages.length === 0 && <p className="py-4 text-center text-sm text-text-muted">{t("chat.empty")}</p>}
    </div>
  );
}
