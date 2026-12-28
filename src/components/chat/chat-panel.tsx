"use client";

import { useId, type KeyboardEvent } from "react";
import type { ChatSummary } from "@/lib/schemas/chat";
import { ChatBody } from "./chat-body";

interface ChatPanelProps {
  id: string;
  campaignId: number;
  summary: ChatSummary | undefined;
  onClose: () => void;
}

/** The chat on a wide screen: a panel under the header on the right, over the page. Escape folds it back. */
export function ChatPanel({ id, campaignId, summary, onClose }: ChatPanelProps) {
  const titleId = useId();
  const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
    }
  };

  return (
    <aside
      id={id}
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      className="fixed right-0 top-16 bottom-0 z-30 flex w-80 flex-col border-l border-border bg-bg-surface shadow-2xl"
    >
      <ChatBody campaignId={campaignId} summary={summary} titleId={titleId} onClose={onClose} />
    </aside>
  );
}
