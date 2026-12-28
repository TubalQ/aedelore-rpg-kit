"use client";

import { useT } from "@/lib/i18n";
import { errorMessage } from "@/lib/api/error-message";
import { CHAT_GROUP, type ChatSummary, type ChatWith } from "@/lib/schemas/chat";
import { personLabel } from "@/lib/chat/people";
import { useChatThread, useMarkChatRead, useSendChat } from "@/hooks/useChat";
import { ChatMessageList } from "./chat-message-list";
import { ChatComposer } from "./chat-composer";
import { ChatBlockButton } from "./chat-block-button";

interface ChatThreadProps {
  campaignId: number;
  summary: ChatSummary;
  withWho: ChatWith;
}

/** One conversation: who sees it, its messages, and the box to write in. */
export function ChatThread({ campaignId, summary, withWho }: ChatThreadProps) {
  const { t } = useT();
  const thread = useChatThread(campaignId, withWho);
  const send = useSendChat(campaignId);
  const group = withWho === CHAT_GROUP;
  const person = group ? undefined : summary.people.find((p) => p.id === withWho);
  const blocked = !group && summary.blocked.includes(withWho);
  const unread = summary.threads.find((th) => th.with === withWho)?.unread ?? 0;
  useMarkChatRead(campaignId, withWho, thread.messages.at(-1)?.id ?? null, unread);

  const name = personLabel(person, t).name;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-1.5 text-xs text-text-muted">
        <span>{group ? t("chat.groupNote") : t("chat.privateNote")}</span>
        {person && <ChatBlockButton campaignId={campaignId} person={person} blocked={blocked} />}
      </div>
      {thread.error ? (
        <p role="alert" className="flex-1 p-4 text-sm text-accent-red">
          {errorMessage(thread.error)}
        </p>
      ) : (
        <ChatMessageList
          campaignId={campaignId}
          summary={summary}
          group={group}
          messages={thread.messages}
          senders={thread.senders}
          loading={thread.isLoading}
          hasOlder={thread.hasNextPage}
          loadingOlder={thread.isFetchingNextPage}
          onOlder={() => void thread.fetchNextPage()}
        />
      )}
      {blocked ? (
        <p className="border-t border-border p-3 text-sm text-text-muted">{t("chat.blockedNotice", { name })}</p>
      ) : (
        <ChatComposer
          sending={send.isPending}
          disabled={!!thread.error}
          onSend={async (body, clientId) => {
            await send.mutateAsync({ to: group ? CHAT_GROUP : [withWho], body, clientId });
          }}
        />
      )}
    </div>
  );
}
