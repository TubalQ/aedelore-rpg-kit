"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, Minus, Plus } from "lucide-react";
import { INVENTORY_LIMITS, type InventoryItem } from "@/lib/schemas/character";
import type { SheetGive } from "@/hooks/usePlayerGive";
import { isFreePickRow } from "@/lib/character/pack";
import { useT } from "@/lib/i18n";
import { GiveToCharacter } from "../give-to-character";
import { PackItemForm } from "./pack-item-form";

interface PackRowProps {
  item: InventoryItem;
  give?: SheetGive;
  onQuantity: (quantity: number) => void;
  onReplace: (item: InventoryItem) => void;
  onRemove: () => void;
  /** Equips the row's gear; absent for a row that is no gear. `canEquip` is false while there is no room (every weapon slot full). */
  equip?: { canEquip: boolean; onEquip: () => void };
}

/** One pack row: name and quantity stepper; open, its description and what can be done with it. */
export function PackRow({ item, give, onQuantity, onReplace, onRemove, equip }: PackRowProps) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  // Gear (a row with a reference) gets more only from the server (the shop, a
  // piece taken off): a save that raises its count is refused (ownedGearGrowth,
  // and freeGearGrowth for a free pick where the sheet does not pick freely).
  const isGear = item.ref !== undefined;
  const keepsStarting = item.starting === true && give?.startingGearLocked === true;
  // A free pick never leaves the character (the give refuses it, giveFreePick).
  const freePick = isFreePickRow(item);
  // A give names the row by its id; a row without one (none since every row has one) cannot be given.
  const rowId = item.id;

  return (
    <div className="rounded border border-border/50 bg-bg-base">
      <div className="flex items-center gap-2 px-2 py-1.5">
        <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm font-medium text-text-base">
          {open ? <ChevronDown size={14} className="shrink-0 text-accent-gold" /> : <ChevronRight size={14} className="shrink-0 text-accent-gold" />}
          <span className="min-w-0 flex-1 break-words">
            {item.name}
            {item.ref?.hp !== undefined && <span className="ml-2 font-mono text-xs text-accent-red">{t("pack.gearHp", { hp: item.ref.hp })}</span>}
            {freePick && <span title={t("pack.freePickHint")} className="ml-2 text-xs text-text-faint">{t("pack.freePick")}</span>}
          </span>
        </button>
        {equip && (
          <button
            type="button"
            onClick={equip.onEquip}
            disabled={editing || !equip.canEquip}
            title={equip.canEquip ? undefined : t("pack.equipFull")}
            className="shrink-0 rounded border border-accent-gold/40 px-2 py-0.5 text-xs text-accent-gold hover:bg-accent-gold/10 disabled:opacity-40 pointer-coarse:min-h-11"
          >
            {t("pack.equip")}
          </button>
        )}
        {/* Off while the edit form is open: it holds its own quantity, and Save writes the whole row. */}
        <div className="flex shrink-0 items-center gap-1">
          <button onClick={() => onQuantity(item.quantity - 1)} disabled={editing || item.quantity <= 1} aria-label={`${t("common.decrease")} ${item.name}`}
            className="cs-step cs-mini-step disabled:opacity-30"><Minus size={12} /></button>
          <span className="cs-num min-w-7 text-center text-sm text-text-base" aria-label={t("pack.quantity")}>{item.quantity}</span>
          <button onClick={() => onQuantity(item.quantity + 1)} disabled={editing || isGear || item.quantity >= INVENTORY_LIMITS.quantity} aria-label={`${t("common.increase")} ${item.name}`}
            title={isGear ? t("pack.gearQuantityHint") : undefined}
            className="cs-step cs-mini-step disabled:opacity-30"><Plus size={12} /></button>
        </div>
      </div>
      {open && (
        <div className="space-y-2 border-t border-border/40 px-3 py-2">
          {editing ? (
            <PackItemForm initial={item} submitLabel={t("common.save")} onCancel={() => setEditing(false)}
              onSubmit={(next) => {
                onReplace(next);
                setEditing(false);
              }} />
          ) : (
            <>
              {item.description ? (
                <p className="whitespace-pre-wrap text-xs text-text-muted">{item.description}</p>
              ) : (
                <p className="text-xs italic text-text-faint">{t("questItems.noText")}</p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button onClick={() => setEditing(true)} className="min-h-6 rounded border border-border/60 px-2 py-0.5 text-xs text-text-muted hover:text-text-base">
                  {t("common.edit")}
                </button>
                <button onClick={onRemove} className="min-h-6 rounded border border-border/60 px-2 py-0.5 text-xs text-text-muted hover:border-accent-red/50 hover:text-accent-red">
                  {t("common.remove")}
                </button>
                {keepsStarting && <span className="text-xs text-text-faint">{t("pack.startingGearLocked")}</span>}
                {give && freePick && <span className="text-xs text-text-faint">{t("pack.freePickNoGive")}</span>}
                {give && rowId && !keepsStarting && !freePick && (
                  <GiveToCharacter what={item.name} give={give} stack={item.quantity}
                    item={(count) => ({ kind: "inventory", rowId, ...(count ? { count } : {}) })} />
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
