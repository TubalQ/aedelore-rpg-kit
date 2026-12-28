// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLocaleStore } from "@/stores/locale-store";
import { translate } from "@/lib/i18n";
import { chatSummaryKey } from "@/hooks/useChat";
import type { ChatSummary } from "@/lib/schemas/chat";
import { DmChatControl } from "./dm-chat-control";

// The DM's control of the campaign chat: it says whether the chat is on or
// paused for the players, and its one button pauses it or turns it back on.

const api = vi.hoisted(() => ({ calls: [] as { path: string; method?: string; body: unknown }[] }));
vi.mock("@/lib/api/client", async (original) => ({
  ...(await original<typeof import("@/lib/api/client")>()),
  api: async (path: string, init?: { method?: string; body?: { paused?: boolean } }) => {
    api.calls.push({ path, method: init?.method, body: init?.body });
    return { ...summary(false), paused: init?.body?.paused ?? false };
  },
}));

let container: HTMLDivElement;
let root: Root;
let qc: QueryClient;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "sv" });
  api.calls = [];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

function summary(paused: boolean): ChatSummary {
  return { me: "dm", isDm: true, paused, people: [], threads: [], blocked: [] };
}

const render = (paused: boolean) => {
  qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  qc.setQueryData(chatSummaryKey(7), summary(paused));
  return act(async () =>
    root.render(
      <QueryClientProvider client={qc}>
        <DmChatControl campaignId={7} />
      </QueryClientProvider>,
    ),
  );
};
/** Clicks and lets the query's observers tell React of the new data (they batch on a timer). */
const click = () =>
  act(async () => {
    button().click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
const button = () => container.querySelector("button") as HTMLButtonElement;
const status = () => container.querySelector("[role=status]")?.textContent;

describe("DmChatControl", () => {
  it("says the chat is on and offers to pause it", async () => {
    await render(false);
    expect(status()).toBe(translate("campaign.chatIsOn", "sv"));
    expect(button().textContent).toBe(translate("campaign.chatPause", "sv"));
  });

  it("says the chat is paused and offers to turn it back on", async () => {
    await render(true);
    expect(status()).toBe(translate("campaign.chatIsPaused", "sv"));
    expect(button().textContent).toBe(translate("campaign.chatResume", "sv"));
  });

  it("pauses the chat with its button and shows the answer", async () => {
    await render(false);
    await click();
    expect(api.calls).toEqual([{ path: "/api/campaigns/7/chat", method: "PATCH", body: { paused: true } }]);
    expect(qc.getQueryData<ChatSummary>(chatSummaryKey(7))?.paused).toBe(true);
    expect(button().textContent).toBe(translate("campaign.chatResume", "sv"));
  });

  it("turns a paused chat back on", async () => {
    await render(true);
    await click();
    expect(api.calls).toEqual([{ path: "/api/campaigns/7/chat", method: "PATCH", body: { paused: false } }]);
    expect(status()).toBe(translate("campaign.chatIsOn", "sv"));
  });
});
