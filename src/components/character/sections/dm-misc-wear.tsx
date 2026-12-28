"use client";

import type { Locale } from "@/lib/schemas/preferences";
import { wearSlotLabel, type WearSlotData } from "@/lib/domain/wear-slots";
import { useT } from "@/lib/i18n";

/** Wear / take off for misc equipment, with the sort and how many of it are worn. */
export function MiscWear({
  worn,
  counts,
  slot,
  wornInSlot,
  locale,
  onWear,
  onTakeOff,
}: {
  worn: boolean;
  /** Worn and within the sort's limit, so its bonuses apply. */
  counts: boolean;
  slot: WearSlotData | undefined;
  wornInSlot: number;
  locale: Locale;
  onWear: () => void;
  onTakeOff: () => void;
}) {
  const { t } = useT();
  const full = !slot || wornInSlot >= slot.limit;
  const count = slot ? `${wearSlotLabel(slot, locale)} ${Math.min(wornInSlot, slot.limit)}/${slot.limit}` : "";
  return (
    <div className="flex flex-wrap items-center gap-2">
      {worn ? (
        <>
          {counts ? (
            <span className="rounded bg-bg-surface px-2 py-0.5 text-accent-green/70">{t("dmEquipment.worn")}</span>
          ) : (
            <span className="rounded bg-bg-surface px-2 py-0.5 text-text-muted">{t("dmEquipment.wornNotCounting")}</span>
          )}
          <button onClick={onTakeOff} className="rounded border border-border px-2 py-0.5 text-text-muted hover:text-text-base">
            {t("dmEquipment.takeOff")}
          </button>
        </>
      ) : (
        <button
          onClick={onWear}
          disabled={full}
          className="rounded bg-accent-green/10 px-2 py-0.5 text-accent-green hover:bg-accent-green/20 disabled:opacity-30"
        >
          {t("dmEquipment.wear")}
        </button>
      )}
      <span className="text-text-faint">{count}</span>
      {!worn && full && slot && <span className="text-text-faint">{t("dmEquipment.slotFull")}</span>}
    </div>
  );
}
