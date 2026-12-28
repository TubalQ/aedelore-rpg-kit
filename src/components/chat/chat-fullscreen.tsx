"use client";

import { useId, useRef } from "react";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import type { ChatSummary } from "@/lib/schemas/chat";
import { ChatBody } from "./chat-body";

interface ChatFullscreenProps {
  id: string;
  campaignId: number;
  summary: ChatSummary | undefined;
  onClose: () => void;
}

/**
 * The chat on a phone: the whole screen, as a modal dialog (focus stays
 * inside, Escape closes it). Under the app's own dialogs and toasts (z-50),
 * over the page and its drawers' backdrops.
 */
export function ChatFullscreen({ id, campaignId, summary, onClose }: ChatFullscreenProps) {
  const dialog = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useDialogFocus(dialog, true, onClose);

  return (
    <div
      ref={dialog}
      id={id}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-40 flex flex-col bg-bg-surface pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
    >
      <ChatBody campaignId={campaignId} summary={summary} titleId={titleId} onClose={onClose} />
    </div>
  );
}
