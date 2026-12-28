import { beforeEach, describe, expect, it } from "vitest";
import { selectChatCampaign, selectChatOpen, selectChatShown, useChatStore } from "./chat-store";

// The chat follows the campaign of the page shown; none, no chat.

describe("the chat's campaign", () => {
  beforeEach(() => useChatStore.setState({ following: [], last: null, open: false, view: { kind: "list" }, hidden: null }));

  it("follows the latest page's campaign and goes when the last page does", () => {
    const releaseA = useChatStore.getState().follow(7);
    expect(selectChatCampaign(useChatStore.getState())).toBe(7);
    const releaseB = useChatStore.getState().follow(8);
    expect(selectChatCampaign(useChatStore.getState())).toBe(8);
    releaseB();
    releaseB();
    expect(selectChatCampaign(useChatStore.getState())).toBe(7);
    releaseA();
    expect(selectChatCampaign(useChatStore.getState())).toBeNull();
  });

  it("closes and starts at the list when the campaign changes, and stays open for the same one", () => {
    const releaseA = useChatStore.getState().follow(7);
    useChatStore.getState().show({ kind: "thread", with: "group" });
    const again = useChatStore.getState().follow(7);
    expect(useChatStore.getState().open).toBe(true);
    again();
    expect(useChatStore.getState().open).toBe(true);
    const other = useChatStore.getState().follow(8);
    expect(useChatStore.getState()).toMatchObject({ open: false, view: { kind: "list" } });
    other();
    releaseA();
  });

  it("stays open across a page change within the campaign", () => {
    const first = useChatStore.getState().follow(7);
    useChatStore.getState().show({ kind: "thread", with: "group" });
    first();
    expect(selectChatCampaign(useChatStore.getState())).toBeNull();
    const next = useChatStore.getState().follow(7);
    expect(useChatStore.getState()).toMatchObject({ open: true, view: { kind: "thread", with: "group" } });
    next();
  });
});

describe("the chat paused for the reader", () => {
  beforeEach(() => useChatStore.setState({ following: [], last: null, open: false, view: { kind: "list" }, hidden: null }));

  it("is neither shown nor open while hidden, and comes back closed", () => {
    const release = useChatStore.getState().follow(7);
    useChatStore.getState().show({ kind: "thread", with: "group" });
    useChatStore.getState().setHidden(7, true);
    expect(selectChatShown(useChatStore.getState())).toBe(false);
    expect(selectChatOpen(useChatStore.getState())).toBe(false);
    expect(useChatStore.getState()).toMatchObject({ open: false, view: { kind: "list" } });
    useChatStore.getState().setHidden(7, false);
    expect(selectChatShown(useChatStore.getState())).toBe(true);
    expect(selectChatOpen(useChatStore.getState())).toBe(false);
    release();
  });

  it("hides only that campaign's chat", () => {
    const releaseA = useChatStore.getState().follow(7);
    useChatStore.getState().setHidden(7, true);
    const releaseB = useChatStore.getState().follow(8);
    expect(selectChatShown(useChatStore.getState())).toBe(true);
    useChatStore.getState().setHidden(8, false);
    expect(useChatStore.getState().hidden).toBe(7);
    releaseB();
    releaseA();
  });
});
