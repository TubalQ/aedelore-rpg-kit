"use client";

import { create } from "zustand";
import type { ChatWith } from "@/lib/schemas/chat";

// The campaign chat's UI state: which campaign the page follows (set
// by the pages that follow a campaign live, useChatCampaign), whether the
// chat is open, and which conversation is shown. No campaign, no chat, and
// none either while the DM has paused it for the reader, a player.

/** What the open chat shows: the list, one conversation, or the DM's whisper to several. */
export type ChatView = { kind: "list" } | { kind: "thread"; with: ChatWith } | { kind: "whisper" };

interface ChatState {
  /** The campaigns pages follow now, the latest last; the chat is the latest one's. */
  following: number[];
  /** The campaign the open state and view below belong to. */
  last: number | null;
  open: boolean;
  view: ChatView;
  /** The campaign whose chat the DM has paused for the reader, a player: not shown, and closed. */
  hidden: number | null;
  /** Follows a campaign while a page shows it; returns the release. */
  follow: (campaignId: number) => () => void;
  setOpen: (open: boolean) => void;
  show: (view: ChatView) => void;
  /** Hides the campaign's chat (and closes it) while it is paused for the reader, or shows it again. */
  setHidden: (campaignId: number, hidden: boolean) => void;
}

const LIST: ChatView = { kind: "list" };

export const useChatStore = create<ChatState>((set) => ({
  following: [],
  last: null,
  open: false,
  view: LIST,
  hidden: null,
  follow: (campaignId) => {
    // Another campaign's chat starts closed, at the list. The same one stays
    // as it was, also across a page change within the campaign.
    set((s) => ({
      following: [...s.following, campaignId],
      ...(s.last === campaignId ? {} : { last: campaignId, open: false, view: LIST }),
    }));
    let released = false;
    return () => {
      if (released) return;
      released = true;
      set((s) => {
        const at = s.following.lastIndexOf(campaignId);
        return { following: at < 0 ? s.following : [...s.following.slice(0, at), ...s.following.slice(at + 1)] };
      });
    };
  },
  setOpen: (open) => set({ open }),
  show: (view) => set({ view, open: true }),
  setHidden: (campaignId, hidden) =>
    set((s) => {
      if (hidden) return s.hidden === campaignId && !s.open ? {} : { hidden: campaignId, open: false, view: LIST };
      return s.hidden === campaignId ? { hidden: null } : {};
    }),
}));

/** The campaign whose chat is shown, or null. */
export const selectChatCampaign = (s: ChatState): number | null => s.following.at(-1) ?? null;

/** The chat is on this page: a campaign is followed and the chat is not paused for the reader. */
export const selectChatShown = (s: ChatState): boolean => {
  const campaignId = selectChatCampaign(s);
  return campaignId !== null && s.hidden !== campaignId;
};

/** The chat is open on this page: the layout makes room for it, and toasts move clear of it. */
export const selectChatOpen = (s: ChatState): boolean => s.open && selectChatShown(s);
