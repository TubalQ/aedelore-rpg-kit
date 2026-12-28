import type { TokenRef } from "../auth/token-ref.js";
import { ApiClient } from "./client.js";

// Färdiga kampanjer: the published ready campaigns, one to read, and
// the import that makes the user's own copy.

export async function listReadyCampaigns(client: ApiClient, token: TokenRef) {
  return client.request<unknown[]>("/api/ready-campaigns", token);
}

export async function getReadyCampaign(client: ApiClient, token: TokenRef, id: number) {
  return client.request<unknown>(`/api/ready-campaigns/${id}`, token);
}

export async function importReadyCampaign(client: ApiClient, token: TokenRef, id: number) {
  return client.request<unknown>(`/api/ready-campaigns/${id}/import`, token, { method: "POST" });
}
