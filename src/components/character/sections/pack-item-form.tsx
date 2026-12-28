"use client";

import { useState, type FormEvent } from "react";
import { INVENTORY_LIMITS, type InventoryItem } from "@/lib/schemas/character";
import { EMPTY_PACK_DRAFT, packDraftOf, packItemFromDraft, type PackDraft } from "@/lib/character/inventory";
import { useT } from "@/lib/i18n";

interface PackItemFormProps {
  /** The row being edited; a new row starts empty. */
  initial?: InventoryItem;
  submitLabel: string;
  onSubmit: (item: InventoryItem) => void;
  onCancel?: () => void;
}

const FIELD = "min-w-0 rounded border border-border bg-bg-base px-2.5 py-1.5 text-sm text-text-base focus:border-accent-gold/50 focus:outline-none";

/** Name, optional description and quantity of a pack row, checked with the pack's schema on submit. */
export function PackItemForm({ initial, submitLabel, onSubmit, onCancel }: PackItemFormProps) {
  const { t } = useT();
  const [draft, setDraft] = useState<PackDraft>(initial ? packDraftOf(initial) : EMPTY_PACK_DRAFT);
  const [invalid, setInvalid] = useState(false);
  const set = (patch: Partial<PackDraft>): void => setDraft((d) => ({ ...d, ...patch }));
  const isGear = initial?.ref !== undefined;

  function submit(e: FormEvent) {
    e.preventDefault();
    const item = packItemFromDraft(draft);
    if (!item) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    onSubmit(item);
    if (!initial) setDraft(EMPTY_PACK_DRAFT);
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <div className="flex gap-2">
        <input value={draft.name} onChange={(e) => set({ name: e.target.value })} maxLength={INVENTORY_LIMITS.name}
          placeholder={t("pack.name")} aria-label={t("pack.name")} aria-invalid={invalid} className={`${FIELD} flex-1`} />
        {/* Gear's count is the server's (ownedGearGrowth): the form keeps it, and the row's - lowers it. */}
        <input type="number" min={1} max={INVENTORY_LIMITS.quantity} value={draft.quantity} disabled={isGear}
          onChange={(e) => set({ quantity: Number(e.target.value) })}
          aria-label={t("pack.quantity")} title={isGear ? t("pack.gearQuantityHint") : t("pack.quantity")} className={`${FIELD} w-20 shrink-0 text-right disabled:opacity-50`} />
      </div>
      <textarea value={draft.description} onChange={(e) => set({ description: e.target.value })} maxLength={INVENTORY_LIMITS.description}
        rows={2} placeholder={t("pack.description")} aria-label={t("pack.description")} className={`${FIELD} w-full resize-y`} />
      {invalid && <p className="text-xs text-accent-red">{t("pack.invalid")}</p>}
      <div className="flex justify-end gap-2">
        {onCancel && (
          <button type="button" onClick={onCancel} className="rounded border border-border px-2.5 py-1 text-xs text-text-muted hover:text-text-base">
            {t("common.cancel")}
          </button>
        )}
        <button type="submit" className="rounded bg-accent-gold/15 px-2.5 py-1 text-xs font-medium text-accent-gold hover:bg-accent-gold/25">
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
