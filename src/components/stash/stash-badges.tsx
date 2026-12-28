"use client";

import { Box, Gift, Landmark, MapPin, Package, Skull, Store, Sword, Swords, Trash2, Users } from "lucide-react";
import { useT } from "@/lib/i18n";
import { RARITIES, RARITY_LABEL_KEYS, type Rarity } from "@/lib/domain/equipment-labels";
import type { StashEntry, StashKind } from "@/lib/schemas/stash";
import { stashStatus } from "@/lib/stash/status";
import { formatPrice, shopRules } from "@/lib/domain/shop";
import { getRules } from "@/lib/domain/rules";
import { dmBase } from "@/lib/character/shop-dm";

const RARITY_STYLE: Record<Rarity, string> = {
  common: "bg-bg-elevated text-text-muted",
  enchanted: "bg-accent-blue/15 text-accent-blue",
  rare: "bg-accent-purple/15 text-accent-purple",
  legendary: "bg-accent-gold/15 text-accent-gold",
};

/** The icon of a stash kind (list rows, the create menu, "Take from the stash"). */
const KIND_ICON: Record<StashKind, { Icon: typeof Package; color: string }> = {
  quest: { Icon: Package, color: "text-accent-gold" },
  equipment: { Icon: Sword, color: "text-accent-green" },
  npc: { Icon: Users, color: "text-accent-blue" },
  enemy: { Icon: Skull, color: "text-accent-red" },
  place: { Icon: Landmark, color: "text-accent-cyan" },
};

export function StashKindIcon({ kind, size = 16 }: { kind: StashKind; size?: number }) {
  const { Icon, color } = KIND_ICON[kind];
  return <Icon size={size} className={`shrink-0 ${color}`} aria-hidden="true" />;
}

export function RarityTag({ rarity }: { rarity: unknown }) {
  const { t } = useT();
  const r: Rarity = (RARITIES as readonly unknown[]).includes(rarity) ? (rarity as Rarity) : "common";
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${RARITY_STYLE[r]}`}>
      {t(RARITY_LABEL_KEYS[r])}
    </span>
  );
}

/** Where an entry is, as one short line with an icon (list rows). */
export function StashStatusLine({ entry }: { entry: StashEntry }) {
  const { t } = useT();
  const status = stashStatus(entry);
  if (status === "given") {
    const held = entry.holders.filter((h) => !h.archived);
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-text-muted">
        <Gift size={14} className="shrink-0 text-accent-green" aria-hidden="true" />
        <span className="truncate">
          {t("stash.statusGiven", { name: held[0].characterName })}
          {held.length > 1 && ` ${t("stash.more", { n: held.length - 1 })}`}
        </span>
      </span>
    );
  }
  if (status === "placed") {
    const p = entry.placements[0];
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-text-muted">
        <MapPin size={14} className="shrink-0 text-accent-cyan" aria-hidden="true" />
        <span className="truncate">
          {p.plannedLocation || p.sessionTitle
            ? t("stash.statusPlaced", { n: p.sessionNumber, where: p.plannedLocation || p.sessionTitle })
            : t("stash.statusPlacedSession", { n: p.sessionNumber })}
          {entry.placements.length > 1 && ` ${t("stash.more", { n: entry.placements.length - 1 })}`}
        </span>
      </span>
    );
  }
  if (entry.uses.length > 0) {
    const u = entry.uses[0];
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-text-muted">
        <Swords size={14} className="shrink-0 text-accent-red" aria-hidden="true" />
        <span className="truncate">
          {t("stash.enemyCopiesIn", { n: u.sessionNumber })}
          {entry.uses.length > 1 && ` ${t("stash.more", { n: entry.uses.length - 1 })}`}
        </span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-text-faint">
      {entry.inTrash ? <Trash2 size={14} className="shrink-0" aria-hidden="true" /> : <Box size={14} className="shrink-0" aria-hidden="true" />}
      {t(entry.inTrash ? "stash.statusTrash" : "stash.statusStash")}
    </span>
  );
}

/** A small tag on a piece of DM equipment ticked into the custom shop: its price and how many are left, or sold out. */
export function StashShopBadge({ entry }: { entry: StashEntry }) {
  const { t } = useT();
  if (!entry.shop?.included) return null;
  const soldOut = entry.shop.stock < 1;
  const shop = shopRules(getRules());
  const base = shop ? dmBase(entry.shop.price, shop) : null;
  // The stored text as the DM wrote it when the rules cannot price it, so the tag never hides the price.
  const price = shop && base !== null ? formatPrice(base, shop) : (entry.shop.price ?? "");
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ${soldOut ? "bg-bg-elevated text-text-faint" : "bg-accent-gold/15 text-accent-gold"}`}>
      <Store size={11} aria-hidden="true" />
      {soldOut ? t("stash.shopBadgeSoldOut", { price }) : t("stash.shopBadge", { price, count: entry.shop.stock })}
    </span>
  );
}
