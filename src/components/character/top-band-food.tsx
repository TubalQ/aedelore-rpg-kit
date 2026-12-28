"use client";

import { useT } from "@/lib/i18n";
import { foodDieLabel, foodOptions } from "@/lib/character/top-band";

/**
 * The band's food cell: the food die is one of the rules' values, picked
 * in a select. 0 shows as "not set" until a die is chosen.
 */
export function FoodSelect({
  label,
  value,
  values,
  onChange,
}: {
  label: string;
  value: number;
  values: readonly number[];
  onChange: (v: number) => void;
}) {
  const { t } = useT();
  return (
    <div className="px-2.5 py-2 border-r border-b border-[color:var(--cs-line-soft)] flex flex-col gap-1 [&:nth-child(2n)]:border-r-0 [&:nth-last-child(-n+2)]:border-b-0">
      <span className="text-[9px] uppercase tracking-[0.2em] text-text-faint" style={{ fontFamily: "var(--font-heading)" }}>{label}</span>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="cs-num w-full border border-border bg-bg-base px-1.5 py-0.5 text-[15px] text-[color:var(--cs-food)] focus:border-accent-gold/50 focus:outline-none"
      >
        {foodOptions(values, value).map((v) => (
          <option key={v} value={v}>
            {foodDieLabel(v) ?? t("overview.foodNotSet")}
          </option>
        ))}
      </select>
    </div>
  );
}
