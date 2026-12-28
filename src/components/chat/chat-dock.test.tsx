// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLocaleStore } from "@/stores/locale-store";
import { selectChatOpen, selectChatShown, useChatStore } from "@/stores/chat-store";
import { translate } from "@/lib/i18n";
import { chatSummaryKey } from "@/hooks/useChat";
import type { ChatSummary } from "@/lib/schemas/chat";
import { ChatDock } from "./chat-dock";

// The chat on top of the app while the DM has paused it: nothing at all for
// a player, the chat as always for the DM, with a line that the players do
// not see it.

vi.mock("@/hooks/useMediaQuery", () => ({ useMediaQuery: () => true }));

let container: HTMLDivElement;
let root: Root;
let unfollow: () => void = () => {};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "sv" });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  useChatStore.setState({ following: [], last: null, open: false, view: { kind: "list" }, hidden: null });
  unfollow = useChatStore.getState().follow(7);
});

afterEach(async () => {
  await act(async () => root.unmount());
  unfollow();
  container.remove();
});

let qc: QueryClient;
const render = (summary: ChatSummary) => {
  qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false, refetchInterval: false } } });
  qc.setQueryData(chatSummaryKey(7), summary);
  return act(async () =>
    root.render(
      <QueryClientProvider client={qc}>
        <ChatDock />
      </QueryClientProvider>,
    ),
  );
};
// As the live signal's refetch does; the query's observers hear it on the next tick.
const update = (summary: ChatSummary) =>
  act(async () => {
    qc.setQueryData(chatSummaryKey(7), summary);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
const openChat = () => act(async () => useChatStore.getState().setOpen(true));

const player: ChatSummary = { me: "p1", isDm: false, paused: true, people: [], threads: [], blocked: [] };
const dm: ChatSummary = {
  me: "dm",
  isDm: true,
  paused: true,
  people: [{ id: "p1", role: "player", characterName: "Aria", displayName: null }],
  threads: [
    { with: "group", unread: 0, lastId: null, lastAt: null },
    { with: "p1", unread: 0, lastId: null, lastAt: null },
  ],
  blocked: [],
};

describe("ChatDock while the chat is paused", () => {
  it("shows a player nothing, open or not", async () => {
    await render(player);
    expect(container.innerHTML).toBe("");
    await openChat();
    expect(container.innerHTML).toBe("");
  });

  it("closes a player's open chat when the DM pauses it, and gives it no room on the page", async () => {
    await render({ ...player, paused: false });
    await openChat();
    expect(selectChatOpen(useChatStore.getState())).toBe(true);
    await update(player);
    expect(container.innerHTML).toBe("");
    expect(selectChatOpen(useChatStore.getState())).toBe(false);
    expect(selectChatShown(useChatStore.getState())).toBe(false);
    await openChat();
    expect(selectChatOpen(useChatStore.getState())).toBe(false);
  });

  it("brings a player's chat back closed when the DM turns it on again", async () => {
    await render({ ...player, paused: false });
    await openChat();
    await update(player);
    await update({ ...player, paused: false });
    expect(selectChatShown(useChatStore.getState())).toBe(true);
    expect(selectChatOpen(useChatStore.getState())).toBe(false);
    expect(container.querySelector("button")).not.toBeNull();
    expect(container.textContent).not.toContain(translate("chat.pausedForPlayers", "sv"));
  });

  it("shows the DM the chat, with the line that the players do not see it", async () => {
    await render(dm);
    expect(container.querySelector("button")).not.toBeNull();
    expect(selectChatShown(useChatStore.getState())).toBe(true);
    await openChat();
    expect(selectChatOpen(useChatStore.getState())).toBe(true);
    expect(container.textContent).toContain(translate("chat.pausedForPlayers", "sv"));
  });

  it("shows a player the chat when it is on", async () => {
    await render({ ...player, paused: false });
    expect(container.querySelector("button")).not.toBeNull();
    await openChat();
    expect(container.textContent).not.toContain(translate("chat.pausedForPlayers", "sv"));
  });
});
