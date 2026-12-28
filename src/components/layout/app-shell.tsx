"use client";

import { type ReactNode } from "react";
import { Sidebar } from "./sidebar";
import { Header } from "./header";
import { useSidebarStore } from "@/stores/sidebar-store";
import { useAutoLogout } from "@/hooks/useAutoLogout";
import { ChatDock } from "@/components/chat/chat-dock";
import { selectChatOpen, selectChatShown, useChatStore } from "@/stores/chat-store";
import { cn } from "@/lib/utils/cn";

export function AppShell({ children }: { children: ReactNode }) {
  const { collapsed } = useSidebarStore();
  const chatHere = useChatStore(selectChatShown);
  const chatOpen = useChatStore(selectChatOpen);
  useAutoLogout();

  return (
    <div className="min-h-screen">
      <Sidebar />
      <Header />
      <main
        className={cn(
          "pt-16 min-h-screen transition-all duration-200",
          "pl-0 md:pl-60",
          collapsed && "md:pl-16",
          // The chat's panel (w-80) beside the page on a wide screen, over it below that.
          chatOpen && "xl:pr-80",
        )}
      >
        {/* Room under the page for the chat's bubble on a phone. */}
        <div className={cn("p-4 md:p-6", chatHere && "max-md:pb-24")}>
          {children}
        </div>
      </main>
      {/* The campaign chat, while a page follows a campaign. */}
      <ChatDock />
    </div>
  );
}
