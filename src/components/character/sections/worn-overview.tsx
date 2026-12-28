"use client";

import type { ReactNode } from "react";
import type { CharacterData } from "@/lib/schemas/character";
import { wornOverview } from "@/lib/character/worn-overview";
import { wearSlotLabel } from "@/lib/domain/wear-slots";
import { tBodyPart, useT } from "@/lib/i18n";

function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-baseline gap-3 border-b border-border/40 py-1.5 last:border-b-0">
      <span className="w-24 shrink-0 text-[11px] uppercase tracking-wide text-text-faint">{label}</span>
      <span className="min-w-0 flex-1 break-words text-sm text-text-base">{children}</span>
    </div>
  );
}

/** Read-only: what the character has equipped and worn right now. Changed on Sheet I and under DM equipment. */
export function WornOverviewSection({ data }: { data: CharacterData }) {
  const { t, locale } = useT();
  const view = wornOverview(data);
  const none = <span className="text-text-faint">{t("common.none")}</span>;

  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold text-text-base">{t("worn.title")}</h2>
      <div className="rounded border border-border/50 bg-bg-base px-3 py-1">
        <Row label={t("worn.weapons")}>{view.weapons.length > 0 ? view.weapons.join(", ") : none}</Row>
        {view.armor.map((a) => (
          <Row key={a.part} label={tBodyPart(a.part, locale)}>{a.name ?? none}</Row>
        ))}
        <Row label={t("worn.shield")}>{view.shield ?? none}</Row>
        {view.slots.map(({ slot, items, count }) => (
          <Row key={slot.name} label={<>{wearSlotLabel(slot, locale)} <span className="cs-num">{count}/{slot.limit}</span></>}>
            {items.length > 0
              ? items.map((item, i) => (
                  <span key={i} className={item.counts ? "" : "text-text-faint"}>
                    {i > 0 && ", "}
                    {item.name}
                    {!item.counts && ` (${t("dmEquipment.wornNotCounting")})`}
                  </span>
                ))
              : none}
          </Row>
        ))}
      </div>
    </section>
  );
}
