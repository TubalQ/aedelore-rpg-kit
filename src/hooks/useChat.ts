"use client";

import { useEffect, useMemo, useRef } from "react";
import { hashKey, useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/error-message";
import { useChatStore } from "@/stores/chat-store";
import { useToastStore } from "@/stores/toast-store";
import type { ChatMessage, ChatPage, ChatPauseInput, ChatPerson, ChatRead, ChatSent, ChatSummary, ChatWith, SendChatMessageInput } from "@/lib/schemas/chat";
import { livePollMs, useLiveStreams } from "@/hooks/live-streams";

// The campaign chat's server state. Every query lives under
// chatKey(campaignId), which the live stream refetches on its "chat" event
// (useCampaignLive); the poll below carries the chat while the stream is down.

const POLL_MS = 60_000;

/** Every chat query of a campaign. */
export const chatKey = (campaignId: number) => ["campaigns", campaignId, "chat"] as const;
/** The reader's chat summary in a campaign. */
export const chatSummaryKey = (campaignId: number) => [...chatKey(campaignId), "summary"] as const;
const threadsKey = (campaignId: number) => [...chatKey(campaignId), "thread"] as const;
const threadKey = (campaignId: number, withWho: ChatWith) => [...threadsKey(campaignId), withWho] as const;

/**
 * Refetches what the chat shows after a new or removed message, in as few
 * requests as it can (players at one table often share one address, and the
 * proxy limits requests per address): the open conversation, whose newest
 * page brings the summary along, or the summary alone when no conversation
 * is open. A query whose latest fetch *started* after `since` (the last
 * signal of a burst) already has the change and is left alone. When it
 * finished does not tell: a fetch on its way when the signal came may have
 * read the conversation before the message was written.
 * `summary`: the summary is refetched too, also beside an open conversation
 * (the campaign's row changed, and with it perhaps whether the chat is paused,
 * which a player's open conversation would only answer with a refusal).
 */
export function refreshChat(qc: QueryClient, campaignId: number, since = 0, summary = false): void {
  const cache = qc.getQueryCache();
  const threads = cache.findAll({ queryKey: threadsKey(campaignId), type: "active" });
  const summaries = cache.findAll({ queryKey: chatSummaryKey(campaignId), type: "active" });
  const targets = summary ? [...summaries, ...threads] : threads.length > 0 ? threads : summaries;
  const started = fetchStarts.get(qc);
  for (const q of targets) {
    if (since > 0 && (started?.get(q.queryHash) ?? 0) > since) continue;
    void qc.invalidateQueries({ queryKey: q.queryKey, exact: true });
  }
}

/** When each chat query's latest fetch of what is newest started, per query client. */
const fetchStarts = new WeakMap<QueryClient, Map<string, number>>();

/** Notes that a fetch of a chat query's newest data starts now (exported for the tests). */
export function markChatFetch(qc: QueryClient, queryKey: QueryKey): void {
  let started = fetchStarts.get(qc);
  if (!started) {
    started = new Map();
    fetchStarts.set(qc, started);
  }
  started.set(hashKey(queryKey), Date.now());
}

const base = (campaignId: number): string => `/api/campaigns/${campaignId}/chat`;
const toastError = (err: unknown): void => {
  useToastStore.getState().addToast(errorMessage(err), "error");
};
const notFound = (err: unknown): boolean => err instanceof ApiError && err.status === 404;

/** The chat follows this campaign while the calling page is shown (0 or less: none). */
export function useChatCampaign(campaignId: number | null | undefined): void {
  useEffect(() => {
    if (!campaignId || campaignId <= 0) return;
    return useChatStore.getState().follow(campaignId);
  }, [campaignId]);
}

/** The reader's conversations, the people and what is unread; an error 404 means no chat here. */
export function useChatSummary(campaignId: number | null) {
  useLiveStreams();
  const qc = useQueryClient();
  return useQuery({
    queryKey: chatSummaryKey(campaignId ?? 0),
    queryFn: ({ queryKey }) => {
      markChatFetch(qc, queryKey);
      return api<ChatSummary>(base(campaignId ?? 0));
    },
    enabled: (campaignId ?? 0) > 0,
    refetchInterval: () => livePollMs(campaignId, POLL_MS),
    retry: (count, err) => !notFound(err) && count < 2,
  });
}

/** The unread messages in all the reader's conversations. */
export function totalUnread(summary: ChatSummary | undefined): number {
  return summary?.threads.reduce((sum, t) => sum + t.unread, 0) ?? 0;
}

/** One conversation, newest page first, as messages oldest first with their senders by id. */
export function useChatThread(campaignId: number, withWho: ChatWith | null) {
  useLiveStreams();
  const qc = useQueryClient();
  const query = useInfiniteQuery({
    queryKey: threadKey(campaignId, withWho ?? ""),
    queryFn: async ({ pageParam, queryKey }) => {
      // Only the newest page can hold a new message; an older page fetched later says nothing about it.
      if (pageParam === null) markChatFetch(qc, queryKey);
      const params = new URLSearchParams({ with: withWho ?? "" });
      if (pageParam !== null) params.set("before", String(pageParam));
      const page = await api<ChatPage>(`${base(campaignId)}/messages?${params}`);
      // The newest page brings the summary: no second request for the unread counts.
      if (page.summary) qc.setQueryData(chatSummaryKey(campaignId), page.summary);
      return page;
    },
    initialPageParam: null as number | null,
    getNextPageParam: (page) => (page.more ? (page.messages[0]?.id ?? null) : null),
    enabled: campaignId > 0 && withWho !== null,
    refetchInterval: () => livePollMs(campaignId, POLL_MS),
  });
  const pages = query.data?.pages;
  const messages = useMemo<ChatMessage[]>(() => (pages ? [...pages].reverse().flatMap((p) => p.messages) : []), [pages]);
  const senders = useMemo(() => new Map<string, ChatPerson>((pages ?? []).flatMap((p) => p.senders.map((s) => [s.id, s]))), [pages]);
  return { ...query, messages, senders };
}

/** Sends a message; the caller keeps the clientId for a retry of the same text. */
export function useSendChat(campaignId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SendChatMessageInput) => api<ChatSent>(`${base(campaignId)}/messages`, { method: "POST", body: input }),
    onSuccess: () => refreshChat(qc, campaignId),
    onError: toastError,
  });
}

/** Removes a message (the sender's own, or the DM's in the group). */
export function useRemoveChatMessage(campaignId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (messageId: number) => api<{ ok: true }>(`${base(campaignId)}/messages/${messageId}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: chatKey(campaignId) }),
    onError: toastError,
  });
}

/** Blocks or unblocks someone. */
export function useChatBlock(campaignId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, blocked }: { userId: string; blocked: boolean }) =>
      blocked
        ? api<{ ok: true }>(`${base(campaignId)}/blocks`, { method: "POST", body: { userId } })
        : api<{ ok: true }>(`${base(campaignId)}/blocks/${userId}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: chatKey(campaignId) }),
    onError: toastError,
  });
}

/** The DM pauses the chat or turns it back on. */
export function useSetChatPaused(campaignId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (paused: boolean) => api<ChatSummary>(base(campaignId), { method: "PATCH", body: { paused } satisfies ChatPauseInput }),
    onSuccess: (summary) => {
      // The answer is the summary; the rest of the chat is fetched again.
      qc.setQueryData(chatSummaryKey(campaignId), summary);
      const answered = hashKey(chatSummaryKey(campaignId));
      void qc.invalidateQueries({ queryKey: chatKey(campaignId), predicate: (q) => q.queryHash !== answered });
    },
    onError: toastError,
  });
}

/**
 * Marks the open conversation read up to its newest message, while the tab
 * is visible and the summary says something in it is unread.
 */
export function useMarkChatRead(campaignId: number, withWho: ChatWith | null, newestId: number | null, unread: number): void {
  const qc = useQueryClient();
  const marked = useRef("");
  useEffect(() => {
    if (withWho === null || newestId === null || unread === 0) return;
    const mark = (): void => {
      const key = `${withWho}:${newestId}`;
      if (document.visibilityState !== "visible" || marked.current === key) return;
      marked.current = key;
      api<ChatRead>(`${base(campaignId)}/read`, { method: "POST", body: { with: withWho, lastId: newestId } })
        .then((read) => qc.setQueryData(chatSummaryKey(campaignId), read.summary))
        .catch((err: unknown) => {
          marked.current = "";
          toastError(err);
        });
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [campaignId, withWho, newestId, unread, qc]);
}
