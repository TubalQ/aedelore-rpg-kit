"use client";

import type { ReactNode } from "react";
import { Megaphone, Users } from "lucide-react";
import { useT } from "@/lib/i18n";
import { CHAT_GROUP, CHAT_UNREAD_CAP, type ChatSummary, type ChatThreadSummary, type ChatWith } from "@/lib/schemas/chat";
import { chatTime, directThreads, personLabel, unreadText } from "@/lib/chat/people";

interface ChatConversationListProps {
  summary: ChatSummary;
  onOpen: (withWho: ChatWith) => void;
  onWhisper: () => void;
}

/** The group first, then a conversation with each person in the campaign (unread first, then the most recent). */
export function ChatConversationList({ summary, onOpen, onWhisper }: ChatConversationListProps) {
  const { t } = useT();
  const group = summary.threads.find((th) => th.with === CHAT_GROUP);
  const direct = directThreads(summary);
  const players = summary.people.filter((p) => p.role === "player");

  return (
    <nav aria-label={t("chat.conversations")} className="flex-1 overflow-y-auto p-2">
      <ul className="space-y-1">
        <li>
          <ConversationButton
            name={t("chat.group")}
            detail={t("chat.groupHint")}
            thread={group}
            icon={<Users size={16} aria-hidden="true" className="text-accent-gold" />}
            onClick={() => onOpen(CHAT_GROUP)}
          />
        </li>
        {direct.map(({ person, thread, blocked }) => {
          const label = personLabel(person, t);
          return (
            <li key={person.id}>
              <ConversationButton
                name={label.name}
                detail={blocked ? t("chat.blocked") : label.detail}
                thread={thread}
                onClick={() => onOpen(person.id)}
              />
            </li>
          );
        })}
      </ul>
      {direct.length === 0 && <p className="px-2 py-3 text-sm text-text-muted">{t("chat.noPlayers")}</p>}
      {summary.isDm && players.length > 0 && (
        <button
          type="button"
          onClick={onWhisper}
          className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-accent-purple/50 px-3 text-sm text-accent-purple hover:bg-accent-purple/10"
        >
          <Megaphone size={16} aria-hidden="true" />
          {t("chat.whisper")}
        </button>
      )}
    </nav>
  );
}

interface ConversationButtonProps {
  name: string;
  detail: string | null;
  thread: ChatThreadSummary | undefined;
  icon?: ReactNode;
  onClick: () => void;
}

function ConversationButton({ name, detail, thread, icon, onClick }: ConversationButtonProps) {
  const { t, locale } = useT();
  const unread = thread?.unread ?? 0;
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-12 w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-bg-elevated"
    >
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-text-base">{name}</span>
        {detail && <span className="block truncate text-xs text-text-muted">{detail}</span>}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        {thread?.lastAt && <span className="text-xs text-text-faint">{chatTime(thread.lastAt, locale)}</span>}
        {unread > 0 && (
          <span className="rounded-full bg-accent-gold px-1.5 text-xs font-semibold leading-5 text-bg-base">
            <span aria-hidden="true">{unreadText(unread, CHAT_UNREAD_CAP)}</span>
            <span className="sr-only">{unread === 1 ? t("chat.unreadOne") : t("chat.unread", { count: unreadText(unread, CHAT_UNREAD_CAP) })}</span>
          </span>
        )}
      </span>
    </button>
  );
}
