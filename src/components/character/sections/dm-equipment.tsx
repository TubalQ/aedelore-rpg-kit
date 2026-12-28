"use client";

import { useState } from "react";
import type { CharacterData } from "@/lib/schemas/character";
import { dmWornView } from "@/lib/character/dm-equipment";
import { heldRowKey } from "@/lib/stash/holdings";
import { useT } from "@/lib/i18n";
import type { SheetGive } from "@/hooks/usePlayerGive";
import { DmEquipmentItem } from "./dm-equipment-item";

interface DmEquipmentProps {
  data: CharacterData;
  onChange: (partial: Partial<CharacterData>) => void;
  /** Giving to another character of the campaign; absent when the viewer cannot give. */
  give?: SheetGive;
}

export function DmEquipmentSection({ data, onChange, give }: DmEquipmentProps) {
  const { t } = useT();
  const [expanded, setExpanded] = useState<string | null>(null);

  if (data.dmEquipment.length === 0) {
    return (
      <section className="rounded-lg border border-border bg-bg-surface p-4">
        <h2 className="text-lg font-semibold text-text-base">{t("dmEquipment.title")}</h2>
        <p className="text-xs text-text-faint mt-2">{t("dmEquipment.noneFromDm")}</p>
      </section>
    );
  }

  const worn = dmWornView(data);

  return (
    <section className="rounded-lg border border-border bg-bg-surface p-4 space-y-3">
      <h2 className="text-lg font-semibold text-text-base">
        {t("dmEquipment.title")} ({data.dmEquipment.length})
      </h2>

      <div className="space-y-1">
        {data.dmEquipment.map((eq, i) => {
          const key = heldRowKey(eq, i);
          const isOpen = expanded === key;
          return (
            <DmEquipmentItem
              key={key}
              data={data}
              index={i}
              worn={worn}
              isOpen={isOpen}
              onToggle={() => setExpanded(isOpen ? null : key)}
              onChange={onChange}
              give={give}
            />
          );
        })}
      </div>
    </section>
  );
}
