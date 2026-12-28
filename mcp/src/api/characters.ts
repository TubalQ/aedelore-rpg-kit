import type { TokenRef } from "../auth/token-ref.js";
import { ApiClient } from "./client.js";

export async function listCharacters(client: ApiClient, token: TokenRef) {
  return client.request<unknown[]>("/api/characters", token);
}

export async function getCharacter(client: ApiClient, token: TokenRef, id: number) {
  return client.request<unknown>(`/api/characters/${id}`, token);
}

export async function createCharacter(
  client: ApiClient,
  token: TokenRef,
  name: string,
  campaignId?: number,
) {
  const body: Record<string, unknown> = { name };
  if (campaignId !== undefined) {
    body.campaignId = campaignId;
  }
  return client.request<unknown>("/api/characters", token, {
    method: "POST",
    body,
  });
}

export async function updateCharacter(
  client: ApiClient,
  token: TokenRef,
  id: number,
  data: Record<string, unknown>,
) {
  return client.request<unknown>(`/api/characters/${id}`, token, {
    method: "PUT",
    body: data,
  });
}

export async function lockCharacterStep(
  client: ApiClient,
  token: TokenRef,
  id: number,
  step: string,
  locked: boolean,
) {
  return client.request<unknown>(`/api/characters/${id}/lock`, token, {
    method: "POST",
    body: { step, locked },
  });
}

export async function spendXp(
  client: ApiClient,
  token: TokenRef,
  id: number,
  deltas: { attributes?: Record<string, number>; skills?: Record<string, number> },
) {
  // The endpoint (SpendXpSchema) takes per-field point DELTAS to add, keyed by
  // display name, e.g. { attributes: { Strength: 1 }, skills: { Athletics: 2 } }.
  return client.request<unknown>(`/api/characters/${id}/xp`, token, {
    method: "POST",
    body: deltas,
  });
}

export async function applyRaceClass(
  client: ApiClient,
  token: TokenRef,
  id: number,
  input: { race: string; class: string; religion?: string },
) {
  // The app applies starting stats + equipment with its own domain functions
  // (the same ones the character wizard uses), so MCP never re-implements them.
  return client.request<unknown>(`/api/characters/${id}/race-class`, token, {
    method: "POST",
    body: input,
  });
}

/** Drinking one potion: the app takes one and rolls and applies what the potion gives (HP, Arcana). */
export async function usePotion(client: ApiClient, token: TokenRef, id: number, potionId: string) {
  return client.request<unknown>(`/api/characters/${id}/potion`, token, { method: "POST", body: { potionId } });
}

/** A short or a long rest: the app rolls and applies what the rules give back. */
export async function restCharacter(client: ApiClient, token: TokenRef, id: number, kind: string) {
  return client.request<unknown>(`/api/characters/${id}/rest`, token, { method: "POST", body: { kind } });
}

/** A player hands a pack row, a quest item or DM equipment to another character in the campaign. */
export async function playerGive(client: ApiClient, token: TokenRef, id: number, body: unknown) {
  return client.request<unknown>(`/api/characters/${id}/give`, token, { method: "POST", body });
}

/** The thief's view: the try, the companions one may steal from, an open bag. */
export async function getStealView(client: ApiClient, token: TokenRef, id: number) {
  return client.request<unknown>(`/api/characters/${id}/steal`, token);
}

/** One step of a theft: open, take, close or seen (the body's action). */
export async function stealAction(client: ApiClient, token: TokenRef, id: number, body: unknown) {
  return client.request<unknown>(`/api/characters/${id}/steal`, token, { method: "POST", body });
}

/** The open shop's quote for the character: offers, repairs and what it buys back. */
export async function getShopQuote(client: ApiClient, token: TokenRef, id: number) {
  return client.request<unknown>(`/api/characters/${id}/shop`, token);
}

/** A purchase, a repair or a sale, with the price read from the quote. */
export async function shopAction(client: ApiClient, token: TokenRef, id: number, body: unknown) {
  return client.request<unknown>(`/api/characters/${id}/shop`, token, { method: "POST", body });
}
