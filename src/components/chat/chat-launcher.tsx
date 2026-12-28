"use client";

import { forwardRef } from "react";
import { MessageCircle } from "lucide-react";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils/cn";
import { unreadText } from "@/lib/chat/people";
import { CHAT_UNREAD_CAP } from "@/lib/schemas/chat";

interface ChatLauncherProps {
  unread: number;
  open: boolean;
  /** The id of the panel it opens. */
  controls: string;
  onToggle: () => void;
}

/**
 * The chat's button: a tab on the right edge on a wide screen (it moves with
 * the panel, so it also folds it back), a round bubble at the bottom right
 * on a phone. Both carry the unread count.
 */
export const ChatLauncher = forwardRef<HTMLButtonElement, ChatLauncherProps>(function ChatLauncher(
  { unread, open, controls, onToggle },
  ref,
) {
  const { t } = useT();
  const label = unread === 1 ? t("chat.openUnreadOne") : unread > 0 ? t("chat.openUnread", { count: unreadText(unread, CHAT_UNREAD_CAP) }) : t("chat.open");
  const badge = unread > 0 && (
    <span
      aria-hidden="true"
      className="absolute -top-1.5 -left-1.5 min-w-5 rounded-full bg-accent-gold px-1.5 text-center text-xs font-semibold leading-5 text-bg-base"
    >
      {unreadText(unread, CHAT_UNREAD_CAP)}
    </span>
  );

  return (
    <button
      ref={ref}
      type="button"
      onClick={onToggle}
      // Escape folds the panel back also while the focus is still on the tab.
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault();
          onToggle();
        }
      }}
      aria-label={open ? t("chat.close") : label}
      aria-expanded={open}
      aria-controls={controls}
      className={cn(
        "fixed z-30 flex items-center justify-center border border-border bg-bg-elevated text-text-base shadow-lg",
        "hover:border-accent-gold/60 hover:text-accent-gold focus-visible:outline-2 focus-visible:outline-accent-gold",
        "transition-[right,colors] duration-200 motion-reduce:transition-none",
        // A phone: a bubble above the bottom edge and the home indicator.
        "bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 h-14 w-14 rounded-full",
        // A wide screen: a tab on the right edge, at the panel's edge while it is open.
        "md:bottom-auto md:top-1/2 md:h-auto md:w-10 md:-translate-y-1/2 md:flex-col md:gap-2 md:rounded-l-lg md:rounded-r-none md:border-r-0 md:py-3",
        open ? "md:right-80" : "md:right-0",
        open && "max-md:hidden",
      )}
    >
      <MessageCircle size={22} aria-hidden="true" className="md:size-[18px]" />
      <span aria-hidden="true" className="hidden text-xs tracking-wide [writing-mode:vertical-rl] md:inline">
        {t("chat.title")}
      </span>
      {badge}
    </button>
  );
});
