"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { TRASH_KEY, useUndoableTrash } from "@/hooks/useTrash";
import { api, type SendOptions } from "@/lib/api/client";
import { cancelRowRefetch, writeSavedRow } from "@/hooks/saved-row";
import { livePollMs, useLiveStreams } from "@/hooks/live-streams";
import type {
  UpdateSessionInput,
  SessionRow,
  SessionSummary,
} from "@/lib/schemas/session";

function campaignSessionsKey(campaignId: number) {
  return ["campaigns", campaignId, "sessions"] as const;
}

export function sessionKey(id: number) {
  return ["sessions", id] as const;
}

// The lists read summaries (no session data); the editor reads the whole session (useSession).
export function useCampaignSessions(campaignId: number) {
  return useQuery({
    queryKey: campaignSessionsKey(campaignId),
    queryFn: () => api<SessionSummary[]>(`/api/campaigns/${campaignId}/sessions?view=summary`),
    enabled: campaignId > 0,
  });
}

// The editor polls so that changes made elsewhere while it is open (the MCP
// during play, another tab) reach its local copy before its next save of the
// same list. Shorter than the character sheet's 30 s: the MCP writes to the
// session several times a minute during play. While the campaign's stream is
// healthy it refetches the session on each change, and the poll slows down
// (livePollMs); a ready campaign's session (no stream) polls as always.
const SESSION_POLL_MS = 10_000;

export function useSession(id: number) {
  useLiveStreams();
  return useQuery({
    queryKey: sessionKey(id),
    queryFn: () => api<SessionRow>(`/api/sessions/${id}`),
    enabled: id > 0,
    refetchInterval: (query) => livePollMs(query.state.data?.campaignId, SESSION_POLL_MS),
  });
}

export function useCreateSession(campaignId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { title?: string; date?: string; location?: string; gameLocation?: string }) =>
      api<SessionRow>(`/api/campaigns/${campaignId}/sessions`, {
        method: "POST",
        body: input,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: campaignSessionsKey(campaignId) });
    },
  });
}

/** A saved session, with the data keys the server merged or left unwritten. */
export type SavedSessionRow = SessionRow & { conflicts?: string[]; merged?: string[] };

export function useUpdateSession(id: number, campaignId: number) {
  const qc = useQueryClient();
  return useMutation({
    // The editor's autosave shows its own status pill with retry.
    meta: { handlesErrors: true },
    mutationFn: ({ send, ...input }: UpdateSessionInput & { send?: SendOptions }) =>
      api<SavedSessionRow>(`/api/sessions/${id}`, {
        method: "PUT",
        body: input,
        ...send,
      }),
    onMutate: () => cancelRowRefetch(qc, sessionKey(id)),
    onSuccess: async ({ conflicts: _conflicts, merged: _merged, ...row }) => {
      await writeSavedRow<SessionRow>(qc, sessionKey(id), row);
      qc.invalidateQueries({ queryKey: campaignSessionsKey(campaignId), exact: true });
    },
  });
}

export function useDeleteSession(campaignId: number) {
  const qc = useQueryClient();
  const notifyTrash = useUndoableTrash();
  return useMutation({
    mutationFn: (id: number) =>
      api<{ success: boolean }>(`/api/sessions/${id}`, {
        method: "DELETE",
      }),
    onSuccess: (_data, id) => {
      qc.invalidateQueries({ queryKey: campaignSessionsKey(campaignId) });
      qc.invalidateQueries({ queryKey: TRASH_KEY });
      notifyTrash("sessions", id);
    },
  });
}

export function useLockSession(id: number, campaignId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<{ success: boolean }>(`/api/sessions/${id}/lock`, {
        method: "POST",
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: sessionKey(id) });
      qc.invalidateQueries({ queryKey: campaignSessionsKey(campaignId) });
    },
  });
}

/** Starts a planned session: its players see it from now on. */
export function useStartSession(id: number, campaignId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<{ success: boolean }>(`/api/sessions/${id}/start`, {
        method: "POST",
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: sessionKey(id) });
      qc.invalidateQueries({ queryKey: campaignSessionsKey(campaignId) });
    },
  });
}

export function useUnlockSession(id: number, campaignId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<{ success: boolean }>(`/api/sessions/${id}/lock`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: sessionKey(id) });
      qc.invalidateQueries({ queryKey: campaignSessionsKey(campaignId) });
    },
  });
}
