// What the shop dialog calls an offer and its list: a potion by its
// label in the reader's language, a body part by its label, a weapon's
// category as the data names it.

import type { Locale } from "@/lib/schemas/preferences";
import type { ShopOffer } from "@/lib/character/shop";
import type { ShopLogKind } from "@/lib/schemas/shop";
import { getPotions, potionLabel } from "@/lib/domain/potions";
import { gameText, tBodyPart, tWeaponType } from "@/lib/i18n/game-terms";
import { DETAIL_SEPARATOR } from "@/lib/character/shop";

/** The offer's name as the reader sees it; the DM's equipment by its name, as everything but a potion. */
export function offerLabel(offer: { kind: ShopLogKind; name: string }, locale: Locale): string {
  if (offer.kind !== "potion") return offer.name;
  const potion = getPotions().find((p) => p.id === offer.name);
  return potion ? potionLabel(potion, locale) : offer.name;
}

/** The line under the name ("1d6 · Simple Melee · 1"): the weapon's subtype or the armor's weight has a name in some languages. */
export function offerDetail(offer: { kind: string; detail: string }, locale: Locale): string {
  if (offer.kind !== "weapon" && offer.kind !== "armor") return offer.detail;
  const text = gameText(offer.kind === "weapon" ? "weapons" : "armor", locale);
  return offer.detail.split(DETAIL_SEPARATOR).map((part) => text(part)).join(DETAIL_SEPARATOR);
}

/** What the merchant is like, in the reader's language. */
export function merchantLine(merchant: { lineEn: string; lineSv: string }, locale: Locale): string {
  // An empty Swedish line shows as empty, not as the English one.
  return locale === "sv" ? merchant.lineSv : gameText("rules", locale)(merchant.lineEn);
}

/** The list's heading; null for the lists the page names itself (ammunition, shields, potions). */
export function groupLabel(offer: Pick<ShopOffer, "kind" | "group">, locale: Locale): string | null {
  if (offer.kind === "weapon") return tWeaponType(offer.group, locale);
  if (offer.kind === "armor") return tBodyPart(offer.group, locale);
  return null;
}
