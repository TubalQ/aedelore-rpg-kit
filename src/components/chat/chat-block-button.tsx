"use client";

import { Ban } from "lucide-react";
import { useT } from "@/lib/i18n";
import type { ChatPerson } from "@/lib/schemas/chat";
import { personLabel } from "@/lib/chat/people";
import { useChatBlock } from "@/hooks/useChat";

interface ChatBlockButtonProps {
  campaignId: number;
  person: ChatPerson;
  blocked: boolean;
}

/** Blocks the person (after asking) or lifts the block. */
export function ChatBlockButton({ campaignId, person, blocked }: ChatBlockButtonProps) {
  const { t } = useT();
  const block = useChatBlock(campaignId);
  const name = personLabel(person, t).name;
  const onClick = (): void => {
    if (!blocked && !window.confirm(t("chat.blockConfirm", { name }))) return;
    block.mutate({ userId: person.id, blocked: !blocked });
  };

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={block.isPending}
      className="flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-xs text-text-muted hover:text-accent-red disabled:opacity-50 pointer-coarse:min-h-11 pointer-coarse:px-3"
    >
      <Ban size={12} aria-hidden="true" />
      {blocked ? t("chat.unblock") : t("chat.block")}
    </button>
  );
}
