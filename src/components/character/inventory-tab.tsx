"use client";

import type { CharacterData } from "@/lib/schemas/character";
import type { SheetGive } from "@/hooks/usePlayerGive";
import { useT } from "@/lib/i18n";
import { QuestItemsSection } from "./sections/quest-items";
import { DmEquipmentSection } from "./sections/dm-equipment";
import { WornOverviewSection } from "./sections/worn-overview";
import { OwnPackSection } from "./sections/own-pack";

interface InventoryTabProps {
  data: CharacterData;
  /** Giving to another character of the campaign; absent for the DM and outside a campaign. */
  give?: SheetGive;
  onChange: (partial: Partial<CharacterData>) => void;
  onImmediate: (partial: Partial<CharacterData>) => void;
}

/**
 * Sheet III: what the DM handed out on the left, what the character
 * has on right now and its own pack on the right. Stacked on phones.
 */
export function InventoryTab({ data, give, onChange, onImmediate }: InventoryTabProps) {
  const { t } = useT();
  return (
    <div className="pt-6 grid min-w-0 gap-9 lg:grid-cols-2 lg:gap-10">
      <div className="flex min-w-0 flex-col gap-7">
        <div className="cs-eyebrow text-center">{t("inventory.colDm")}</div>
        <QuestItemsSection data={data} onChange={onChange} give={give} />
        <DmEquipmentSection data={data} onChange={onImmediate} give={give} />
      </div>
      <div className="flex min-w-0 flex-col gap-7">
        <div className="cs-eyebrow text-center">{t("inventory.colOwn")}</div>
        <WornOverviewSection data={data} />
        <OwnPackSection data={data} onChange={onImmediate} give={give} />
      </div>
    </div>
  );
}
