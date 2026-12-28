"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { DmShop, ShopAction, ShopHaggleResult, ShopState } from "@/lib/schemas/shop";
import type { ShopHaggleLogEntry, ShopLogEntry, ShopResult } from "@/lib/db/queries/shop";

// The DM's shop. Its state sits under the campaign's key, so the live
// stream's change to the campaign row (the DM opening or closing it) lights or
// greys the players' Shop button at once, and a change to a stash entry (a
// purchase from the custom shop, the DM's edit of an item) refetches what the
// custom shop offers. The DM's log sits under the campaign's characters, so a
// purchase (which writes the character) refreshes it.

export function shopKey(campaignId: number) {
  return ["campaigns", campaignId, "shop"] as const;
}

/** Whether the campaign's shop is open, its size, what the custom shop offers and the caller's priced DM items. */
export function useShopState(campaignId: number | null, enabled = true) {
  return useQuery({
    queryKey: shopKey(campaignId ?? 0),
    queryFn: () => api<ShopState>(`/api/campaigns/${campaignId}/shop`),
    enabled: enabled && !!campaignId && campaignId > 0,
  });
}

/** The DM opens a size or closes the shop, rolls the stock again or renames the merchant. Errors toast by the mutation cache. */
export function useDmShop(campaignId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: DmShop) => api<ShopState>(`/api/campaigns/${campaignId}/shop`, { method: "POST", body: input }),
    onSuccess: (state) => qc.setQueryData(shopKey(campaignId), state),
  });
}

/** A purchase, a repair or a sale. Errors toast by the mutation cache; a closed shop refetches its state. */
export function useShopAction(characterId: number, campaignId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (action: ShopAction) => api<ShopResult>(`/api/characters/${characterId}/shop`, { method: "POST", body: action }),
    // The purse, the pack, the potions or the armor's HP changed; or the
    // price or the shop did, and the page shows them again. Returned, so the
    // payment counts as done (and its buttons free) only with the new sheet.
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["characters"] }),
        campaignId ? qc.invalidateQueries({ queryKey: shopKey(campaignId) }) : Promise.resolve(),
      ]),
  });
}

/** A haggle in the open catalog shop: the server rolls. Errors toast by the mutation cache; the shop's state follows (the visit's prices). */
export function useShopHaggle(characterId: number, campaignId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<ShopHaggleResult>(`/api/characters/${characterId}/shop`, { method: "POST", body: { action: "haggle" } }),
    onSettled: () => (campaignId ? qc.invalidateQueries({ queryKey: shopKey(campaignId) }) : Promise.resolve()),
  });
}

function shopLogKey(campaignId: number) {
  return ["campaigns", campaignId, "characters", "shop-log"] as const;
}

/** The DM's log of purchases, repairs and sales, and of the haggles. */
export function useShopLog(campaignId: number, enabled: boolean) {
  return useQuery({
    queryKey: shopLogKey(campaignId),
    queryFn: () => api<{ entries: ShopLogEntry[]; haggles?: ShopHaggleLogEntry[] }>(`/api/campaigns/${campaignId}/shop/log`),
    enabled: enabled && campaignId > 0,
  });
}

/** The DM clears the shop log. Errors toast by the mutation cache. */
export function useClearShopLog(campaignId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ removed: number }>(`/api/campaigns/${campaignId}/shop/log`, { method: "DELETE" }),
    onSettled: () => qc.invalidateQueries({ queryKey: shopLogKey(campaignId) }),
  });
}
