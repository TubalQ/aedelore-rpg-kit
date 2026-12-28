"use client";

import { useState } from "react";
import type { ShopHaggle, ShopHaggleResult } from "@/lib/schemas/shop";
import { STEAL_DIE } from "@/lib/domain/steal";
import { useShopHaggle } from "@/hooks/useShop";
import { useT } from "@/lib/i18n";

interface ShopHaggleRowProps {
  characterId: number;
  campaignId: number;
  /** The character's haggle in this visit, as the shop's state has it; null before one. */
  done: ShopHaggle | null;
  /** The skill rolled, as the reader names it. */
  skill: string;
}

/**
 * Haggling in the open catalog shop: once per character and visit, a d20
 * the server rolls against a DC the player never sees. Before it, a button;
 * after it, what came of it: the roll of this dialog when there is one, else
 * the stored outcome. A failed request shows its error by the mutation
 * cache's toast and keeps the button. The dialog keys the row by the visit,
 * so a new visit (Reroll, another size, the shop opened again) drops the
 * old roll.
 */
export function ShopHaggleRow({ characterId, campaignId, done, skill }: ShopHaggleRowProps) {
  const { t } = useT();
  const haggle = useShopHaggle(characterId, campaignId);
  const [roll, setRoll] = useState<ShopHaggleResult | null>(null);

  if (roll) return <HaggleOutcome roll={roll} />;
  if (done) {
    return (
      <p role="status" className={`mt-2 text-xs ${done.success ? "text-accent-green" : "text-accent-red"}`}>
        {t(done.success ? "shop.haggledCheaper" : "shop.haggledDearer", { percent: Math.abs(done.percent) })}
      </p>
    );
  }
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={haggle.isPending}
        onClick={() =>
          haggle.mutate(undefined, {
            onSuccess: (result) => setRoll(result),
          })
        }
        className="inline-flex min-h-9 items-center rounded border border-accent-gold/40 bg-accent-gold/10 px-3 text-xs text-accent-gold hover:bg-accent-gold/20 disabled:opacity-50"
      >
        {haggle.isPending ? t("shop.haggling") : t("shop.haggle")}
      </button>
      <span className="text-xs text-text-muted">{t("shop.haggleHint", { skill })}</span>
    </div>
  );
}

function HaggleOutcome({ roll }: { roll: ShopHaggleResult }) {
  const { t } = useT();
  return (
    <div role="status" className={`mt-2 rounded-lg border px-3 py-2 text-sm ${roll.success ? "border-accent-green/40 text-accent-green" : "border-accent-red/40 text-accent-red"}`}>
      <p className="font-mono text-xs text-text-muted">{t("steal.rollLine", { natural: roll.natural, skill: roll.skill, total: roll.total })}</p>
      {roll.natural === STEAL_DIE && <p className="text-xs">{t("steal.natural20")}</p>}
      {roll.natural === 1 && <p className="text-xs">{t("steal.natural1")}</p>}
      <p>{t(roll.success ? "shop.haggledCheaper" : "shop.haggledDearer", { percent: Math.abs(roll.percent) })}</p>
    </div>
  );
}
