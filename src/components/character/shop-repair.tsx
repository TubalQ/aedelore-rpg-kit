"use client";

import type { CharacterData } from "@/lib/schemas/character";
import type { ShopAction, ShopDmSource } from "@/lib/schemas/shop";
import type { ShopRules } from "@/systems/types";
import { repairs } from "@/lib/character/shop";
import { formatPrice, repairPercent } from "@/lib/domain/shop";
import { useT } from "@/lib/i18n";

interface ShopRepairProps {
  data: CharacterData;
  /** The character's DM items with a price in the stash: those with HP lost are repaired too. */
  held?: readonly ShopDmSource[];
  shop: ShopRules;
  wealth: number;
  busy: boolean;
  onRepair: (body: ShopAction, done: string) => Promise<boolean>;
}

/** The worn armor and shield and the priced DM items that have lost HP, each with its repair's price, and one repair of all with the total. */
export function ShopRepair({ data, held = [], shop, wealth, busy, onRepair }: ShopRepairProps) {
  const { t } = useT();
  const list = repairs(data, shop, held);
  const total = list.reduce((sum, r) => sum + r.price, 0);

  function repair(slots: string[], price: number): void {
    void onRepair({ action: "repair", slots, expected: price }, t("shop.repaired", { price: formatPrice(price, shop) }));
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-text-muted">{t("shop.repairHint", { percent: repairPercent(shop) })}</p>
      {list.length === 0 ? (
        <p className="text-sm text-text-faint">{t("shop.repairNone")}</p>
      ) : (
        <>
          <ul className="space-y-1">
            {list.map((r) => (
              <li key={r.slot} className="flex items-center gap-2 rounded border border-border/50 bg-bg-base px-2.5 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-text-base">{r.name}</span>
                  <span className="block font-mono text-xs text-text-faint">{t("shop.repairLine", { hp: r.hp, max: r.maxHp })}</span>
                </span>
                <span className={`shrink-0 font-mono text-xs ${r.price <= wealth ? "text-accent-gold" : "text-accent-red"}`}>{formatPrice(r.price, shop)}</span>
                <button
                  type="button"
                  onClick={() => repair([r.slot], r.price)}
                  disabled={busy || r.price > wealth}
                  className="min-h-9 shrink-0 rounded border border-border px-2.5 text-xs text-text-muted hover:border-accent-gold/40 hover:text-text-base disabled:opacity-50"
                >
                  {t("shop.repair")}
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => repair(list.map((r) => r.slot), total)}
            disabled={busy || total > wealth}
            className="inline-flex min-h-9 w-full items-center justify-center rounded border border-accent-gold/40 bg-accent-gold/10 px-3 text-sm text-accent-gold hover:bg-accent-gold/20 disabled:opacity-50"
          >
            {t("shop.repairAll", { price: formatPrice(total, shop) })}
          </button>
          {total > wealth && <p className="text-xs text-accent-red">{t("shop.tooPoor")}</p>}
        </>
      )}
    </div>
  );
}
