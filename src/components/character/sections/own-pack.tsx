"use client";

import type { CharacterData } from "@/lib/schemas/character";
import type { SheetGive } from "@/hooks/usePlayerGive";
import { addPackItemPatch, packQuantityPatch, removePackItemPatch, replacePackItemPatch } from "@/lib/character/inventory";
import { canEquipFromPack, equipFromPackPatch } from "@/lib/character/equipment";
import { useT } from "@/lib/i18n";
import { PackItemForm } from "./pack-item-form";
import { PackRow } from "./pack-row";

interface OwnPackProps {
  data: CharacterData;
  /** Saves at once: every pack change is a button or a submitted form. */
  onChange: (partial: Partial<CharacterData>) => void;
  give?: SheetGive;
}

/** The player's own pack: what the character carries that the DM did not hand out. */
export function OwnPackSection({ data, onChange, give }: OwnPackProps) {
  const { t } = useT();

  function remove(index: number) {
    if (!window.confirm(t("pack.removeConfirm", { name: data.inventory[index].name }))) return;
    onChange(removePackItemPatch(data, index));
  }

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-text-base">
        {t("pack.title")} ({data.inventory.length})
      </h2>
      {data.inventory.length === 0 && <p className="text-xs text-text-faint">{t("pack.none")}</p>}
      <div className="space-y-1.5">
        {data.inventory.map((item, i) => (
          <PackRow
            key={item.id ?? `${i}:${item.name}`}
            item={item}
            give={give}
            onQuantity={(q) => {
              const patch = packQuantityPatch(data, i, q);
              if (patch) onChange(patch);
            }}
            onReplace={(next) => onChange(replacePackItemPatch(data, i, next))}
            onRemove={() => remove(i)}
            equip={
              item.ref
                ? {
                    canEquip: canEquipFromPack(data, i),
                    onEquip: () => {
                      const patch = equipFromPackPatch(data, i);
                      if (patch) onChange(patch);
                    },
                  }
                : undefined
            }
          />
        ))}
      </div>
      <div className="rounded border border-dashed border-border/60 p-2.5">
        <PackItemForm submitLabel={t("pack.add")} onSubmit={(item) => onChange(addPackItemPatch(data, item))} />
      </div>
    </section>
  );
}
