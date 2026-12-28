"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n";
import { useToastStore } from "@/stores/toast-store";
import type { ChatSummary } from "@/lib/schemas/chat";
import { personLabel } from "@/lib/chat/people";
import { useSendChat } from "@/hooks/useChat";
import { ChatComposer } from "./chat-composer";

interface ChatWhisperProps {
  campaignId: number;
  summary: ChatSummary;
  /** After the send: back to the list. */
  onSent: () => void;
}

/**
 * The DM's whisper to several players: the same text, one message in each
 * chosen player's conversation with the DM. A player the DM has blocked is
 * not offered.
 */
export function ChatWhisper({ campaignId, summary, onSent }: ChatWhisperProps) {
  const { t } = useT();
  const send = useSendChat(campaignId);
  const blocked = new Set(summary.blocked);
  const players = summary.people.filter((p) => p.role === "player" && !blocked.has(p.id));
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const toggle = (id: string): void =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <p className="mb-3 text-xs text-text-muted">{t("chat.whisperHint")}</p>
        {players.length === 0 ? (
          <p className="text-sm text-text-muted">{t("chat.noPlayers")}</p>
        ) : (
          <fieldset>
            <legend className="mb-1 text-sm font-medium text-text-base">{t("chat.whisperPick")}</legend>
            <ul className="space-y-1">
              {players.map((p) => {
                const label = personLabel(p, t);
                return (
                  <li key={p.id}>
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-bg-elevated">
                      <input
                        type="checkbox"
                        checked={chosen.has(p.id)}
                        onChange={() => toggle(p.id)}
                        className="size-4 accent-accent-gold"
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-sm text-text-base">{label.name}</span>
                        {label.detail && <span className="block truncate text-xs text-text-muted">{label.detail}</span>}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        )}
      </div>
      <ChatComposer
        sending={send.isPending}
        disabled={players.length === 0}
        onSend={async (body, clientId) => {
          if (chosen.size === 0) {
            useToastStore.getState().addToast(t("chat.whisperNone"), "error");
            throw new Error("no players chosen");
          }
          const sent = await send.mutateAsync({ to: [...chosen], body, clientId });
          useToastStore.getState().addToast(t("chat.whisperSent", { count: sent.messages.length }), "success");
          onSent();
        }}
      />
    </div>
  );
}
