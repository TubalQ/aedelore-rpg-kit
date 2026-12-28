"use client";

import { useMemo, useState } from "react";
import type { CharacterData } from "@/lib/schemas/character";
import type { ShopAction, ShopKind, ShopStockOffer } from "@/lib/schemas/shop";
import type { ShopRules } from "@/systems/types";
import { offerRoom, stockUnitPrice } from "@/lib/character/shop";
import { groupLabel, offerLabel } from "@/lib/character/shop-labels";
import { getPotions, potionForClass } from "@/lib/domain/potions";
import { useT, type TranslationKey } from "@/lib/i18n";
import { ShopBuyRow } from "./shop-buy-row";

interface ShopBuyProps {
  /** The visit's stock, as the server stored it (every class's potions: this list keeps the character's). */
  stock: readonly ShopStockOffer[];
  data: CharacterData;
  shop: ShopRules;
  /** The percent the character's haggle in the visit puts on its purchases; 0 without one. */
  haggle: number;
  /** The purse's worth in copper. */
  wealth: number;
  busy: boolean;
  onBuy: (body: ShopAction, done: string) => Promise<boolean>;
}

const KIND_HEADING: Record<Exclude<ShopKind, "weapon" | "armor">, TranslationKey> = {
  ammunition: "shop.groupAmmunition",
  shield: "shop.groupShield",
  potion: "shop.groupPotion",
};

const keyOf = (o: Pick<ShopStockOffer, "kind" | "name" | "group">): string => `${o.kind}:${o.group}:${o.name}`;

/**
 * The visit's stock for this character, by list, with a search; the day's
 * find comes first under its own heading. A row opens to pick how many and
 * pay. Prices are the visit's, after Worthiness and the haggle
 * (stockUnitPrice), as the server charges them.
 */
export function ShopBuy({ stock, data, shop, haggle, wealth, busy, onBuy }: ShopBuyProps) {
  const { t, locale } = useT();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const offers = useMemo(() => {
    const potions = new Map(getPotions().map((p) => [p.id, p]));
    const mine = stock.filter((o) => {
      const potion = o.kind === "potion" ? potions.get(o.name) : undefined;
      return o.kind !== "potion" || (potion !== undefined && potionForClass(potion, data.class));
    });
    return [...mine.filter((o) => o.deal), ...mine.filter((o) => !o.deal)];
  }, [stock, data.class]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out: { heading: string; offers: ShopStockOffer[] }[] = [];
    for (const o of offers) {
      if (q && !offerLabel(o, locale).toLowerCase().includes(q)) continue;
      const heading = o.deal ? t("shop.deal") : (groupLabel(o, locale) ?? t(KIND_HEADING[o.kind as keyof typeof KIND_HEADING]));
      const group = out.find((g) => g.heading === heading);
      if (group) group.offers.push(o);
      else out.push({ heading, offers: [o] });
    }
    return out;
  }, [offers, query, locale, t]);

  if (offers.length === 0) return <p className="text-sm text-text-faint">{t("shop.nothing")}</p>;

  return (
    <div className="space-y-3">
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("shop.search")}
        aria-label={t("shop.search")}
        className="w-full rounded-md border border-border bg-bg-base px-3 py-2 text-sm text-text-base focus:border-accent-gold/50 focus:outline-none"
      />
      {groups.length === 0 && <p className="text-sm text-text-faint">{t("shop.noMatch")}</p>}
      {groups.map((g) => (
        <section key={g.heading} className="space-y-1">
          <h4 className="text-xs uppercase tracking-wide text-text-faint">{g.heading}</h4>
          {g.offers.map((o) => (
            <ShopBuyRow
              key={keyOf(o)}
              offer={o}
              label={offerLabel(o, locale)}
              unit={stockUnitPrice(o, data, shop, haggle)}
              room={offerRoom(o, data)}
              wealth={wealth}
              shop={shop}
              open={picked === keyOf(o)}
              busy={busy}
              onOpen={() => setPicked(picked === keyOf(o) ? null : keyOf(o))}
              onBuy={async (quantity, total) => {
                const done = t(o.kind === "potion" ? "shop.boughtPotion" : "shop.bought", { item: offerLabel(o, locale), count: quantity });
                const group = o.kind === "armor" ? { group: o.group } : {};
                if (await onBuy({ action: "buy", kind: o.kind, name: o.name, ...group, quantity, expected: total }, done)) setPicked(null);
              }}
            />
          ))}
        </section>
      ))}
    </div>
  );
}
