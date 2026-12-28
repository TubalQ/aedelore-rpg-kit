"use client";

import { SHEET_TABS, type SheetTab } from "@/hooks/useSheetTab";
import { useT, type TranslationKey } from "@/lib/i18n";

const TAB_LABELS: Record<SheetTab, TranslationKey> = {
  1: "sheet.tabCombat",
  2: "sheet.tabLore",
  3: "sheet.tabInventory",
};

/** The sheet's tab bar: Sheet I (combat), II (lore) and III (inventory). */
export function SheetTabs({ tab, onSelect }: { tab: SheetTab; onSelect: (tab: SheetTab) => void }) {
  const { t } = useT();
  return (
    <div className="cs-tabs" role="tablist">
      {SHEET_TABS.map((n) => (
        <button key={n} className="cs-tab" role="tab" aria-selected={tab === n} onClick={() => onSelect(n)}>
          {t(TAB_LABELS[n])}
        </button>
      ))}
    </div>
  );
}
