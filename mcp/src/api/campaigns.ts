import type { TokenRef } from "../auth/token-ref.js";
import { ApiClient } from "./client.js";

export async function listCampaigns(client: ApiClient, token: TokenRef) {
  return client.request<unknown[]>("/api/campaigns", token);
}

export async function getCampaign(client: ApiClient, token: TokenRef, id: number) {
  return client.request<unknown>(`/api/campaigns/${id}`, token);
}

export async function createCampaign(
  client: ApiClient,
  token: TokenRef,
  name: string,
  description: string,
) {
  return client.request<unknown>("/api/campaigns", token, {
    method: "POST",
    body: { name, description },
  });
}

export async function updateCampaign(
  client: ApiClient,
  token: TokenRef,
  id: number,
  data: { name?: string; description?: string },
) {
  return client.request<unknown>(`/api/campaigns/${id}`, token, {
    method: "PUT",
    body: data,
  });
}

export async function generateShareCode(client: ApiClient, token: TokenRef, id: number) {
  return client.request<unknown>(`/api/campaigns/${id}/share`, token, {
    method: "POST",
  });
}

export async function revokeShareCode(client: ApiClient, token: TokenRef, id: number) {
  return client.request<unknown>(`/api/campaigns/${id}/share`, token, {
    method: "DELETE",
  });
}

export async function joinCampaign(client: ApiClient, token: TokenRef, shareCode: string) {
  return client.request<unknown>("/api/campaigns/join", token, {
    method: "POST",
    body: { shareCode },
  });
}

export async function leaveCampaign(client: ApiClient, token: TokenRef, id: number) {
  return client.request<unknown>(`/api/campaigns/${id}/leave`, token, {
    method: "DELETE",
  });
}

export async function listPlayers(client: ApiClient, token: TokenRef, id: number) {
  return client.request<unknown[]>(`/api/campaigns/${id}/players`, token);
}

export async function kickPlayer(
  client: ApiClient,
  token: TokenRef,
  campaignId: number,
  playerId: string,
) {
  return client.request<unknown>(`/api/campaigns/${campaignId}/players/${encodeURIComponent(playerId)}`, token, {
    method: "DELETE",
  });
}

export async function getPlayerView(client: ApiClient, token: TokenRef, id: number) {
  return client.request<unknown>(`/api/campaigns/${id}/player-view`, token);
}

export async function listCampaignCharacters(client: ApiClient, token: TokenRef, id: number) {
  return client.request<unknown[]>(`/api/campaigns/${id}/characters`, token);
}

export async function characterControl(
  client: ApiClient,
  token: TokenRef,
  campaignId: number,
  action: Record<string, unknown>,
) {
  return client.request<unknown>(`/api/campaigns/${campaignId}/characters/control`, token, {
    method: "POST",
    body: action,
  });
}

/**
 * The campaign's sessions, oldest first: whole rows with their data, or with
 * `view: "summary"` what a list shows (number, title, date, status, scenes)
 * without the data. `ids` keeps only those sessions.
 */
export async function listCampaignSessions(
  client: ApiClient,
  token: TokenRef,
  id: number,
  options: { view?: "summary"; ids?: readonly number[] } = {},
) {
  const query = [
    options.view ? `view=${options.view}` : "",
    options.ids ? `ids=${options.ids.join(",")}` : "",
  ].filter(Boolean);
  return client.request<unknown[]>(`/api/campaigns/${id}/sessions${query.length ? `?${query.join("&")}` : ""}`, token);
}

export async function createSession(
  client: ApiClient,
  token: TokenRef,
  campaignId: number,
  data: Record<string, unknown>,
) {
  return client.request<unknown>(`/api/campaigns/${campaignId}/sessions`, token, {
    method: "POST",
    body: data,
  });
}

// ─── Item box (förråd) ───────────────────────────────────────

export async function getCampaignBox(client: ApiClient, token: TokenRef, id: number) {
  return client.request<unknown[]>(`/api/campaigns/${id}/box`, token);
}

export async function campaignBoxAction(
  client: ApiClient,
  token: TokenRef,
  id: number,
  action: Record<string, unknown>,
) {
  return client.request<unknown>(`/api/campaigns/${id}/box`, token, {
    method: "POST",
    body: action,
  });
}

/** Creates a campaign stash entry: {kind, data} as the app's StashContentSchema takes it. */
export async function createStashEntry(
  client: ApiClient,
  token: TokenRef,
  id: number,
  content: { kind: string; data: Record<string, unknown> },
) {
  return client.request<unknown>(`/api/campaigns/${id}/stash`, token, {
    method: "POST",
    body: content,
  });
}

/** One campaign stash entry with its time of change: {id, kind, data, updatedAt}. */
export async function getStashEntry(client: ApiClient, token: TokenRef, campaignId: number, stashId: number) {
  return client.request<unknown>(`/api/campaigns/${campaignId}/stash/${stashId}`, token);
}

/** A bestiary creature as enemy template fields, made by the app: {creature, name, template, creatureRev, templateAt}. */
export async function getCreatureEnemy(client: ApiClient, token: TokenRef, slug: string, count: number) {
  return client.request<unknown>(`/api/creatures/${encodeURIComponent(slug)}/enemy?count=${count}`, token);
}

/** The campaign's shop: { size } (null while closed), and for a small, medium or large shop the visit, its shelf, merchant and haggles. Players and the DM read it. */
export async function getShopState(client: ApiClient, token: TokenRef, campaignId: number) {
  return client.request<unknown>(`/api/campaigns/${campaignId}/shop`, token);
}

/** The DM opens the shop at a size, rolls the visit again, renames its merchant, or closes it. */
export async function setShop(client: ApiClient, token: TokenRef, campaignId: number, body: unknown) {
  return client.request<unknown>(`/api/campaigns/${campaignId}/shop`, token, { method: "POST", body });
}

/** The DM sets a stash equipment entry's price, stock and tick in the custom shop: {price, stock, included} back. */
export async function setStashShop(client: ApiClient, token: TokenRef, campaignId: number, stashId: number, body: unknown) {
  return client.request<unknown>(`/api/campaigns/${campaignId}/stash/${stashId}/shop`, token, { method: "PATCH", body });
}

/** The DM's log of what was bought, repaired and sold, and the haggles. */
export async function getShopLog(client: ApiClient, token: TokenRef, campaignId: number) {
  return client.request<unknown>(`/api/campaigns/${campaignId}/shop/log`, token);
}

/** The DM's log of every theft roll, with the DC. */
export async function getTheftLog(client: ApiClient, token: TokenRef, campaignId: number) {
  return client.request<unknown>(`/api/campaigns/${campaignId}/thefts`, token);
}
