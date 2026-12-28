"use client";

import { useCallback, useEffect, useId, useRef } from "react";
import { ApiError } from "@/lib/api/client";
import { selectChatCampaign, useChatStore } from "@/stores/chat-store";
import { totalUnread, useChatSummary } from "@/hooks/useChat";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { ChatLauncher } from "./chat-launcher";
import { ChatPanel } from "./chat-panel";
import { ChatFullscreen } from "./chat-fullscreen";

/**
 * The campaign chat on top of the app: a tab on the right edge and a
 * panel that folds out from it on a wide screen, a bubble and a full-screen
 * view on a phone. Shown only while a page follows a campaign the reader is
 * in (useChatCampaign); the summary's 404 means no chat here, and a player
 * sees none while the DM has paused it.
 */
export function ChatDock() {
  const campaignId = useChatStore(selectChatCampaign);
  if (campaignId === null) return null;
  return <ChatDockFor key={campaignId} campaignId={campaignId} />;
}

function ChatDockFor({ campaignId }: { campaignId: number }) {
  const summary = useChatSummary(campaignId);
  const open = useChatStore((s) => s.open);
  const setOpen = useChatStore((s) => s.setOpen);
  const setHidden = useChatStore((s) => s.setHidden);
  const wide = useMediaQuery("(min-width: 768px)");
  const panelId = useId();
  const launcher = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    launcher.current?.focus();
  }, [setOpen]);

  // Paused by the DM: no chat at all for a player, until the DM turns it back
  // on. The store hears it too, so the page gives no room to a chat that is
  // not there, and the chat comes back closed.
  const pausedForMe = summary.data?.paused === true && !summary.data.isDm;
  useEffect(() => {
    setHidden(campaignId, pausedForMe);
  }, [campaignId, pausedForMe, open, setHidden]);
  useEffect(() => () => setHidden(campaignId, false), [campaignId, setHidden]);

  const gone = summary.error instanceof ApiError && summary.error.status === 404;
  if (gone || (!summary.data && !summary.error)) return null;
  if (pausedForMe) return null;

  return (
    <>
      <ChatLauncher
        ref={launcher}
        unread={totalUnread(summary.data)}
        open={open}
        controls={panelId}
        onToggle={() => setOpen(!open)}
      />
      {open &&
        (wide ? (
          <ChatPanel id={panelId} campaignId={campaignId} summary={summary.data} onClose={close} />
        ) : (
          <ChatFullscreen id={panelId} campaignId={campaignId} summary={summary.data} onClose={close} />
        ))}
    </>
  );
}
