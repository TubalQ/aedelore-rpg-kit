"use client";

import { useT } from "@/lib/i18n";

/** Segmented pip bar: caps at 10 cells so it stays legible on a phone. */
function Pips({ cur, max, fill }: { cur: number; max: number; fill: string }) {
  const cap = Math.min(Math.max(max, 1), 10);
  const filled = Math.round((cur / Math.max(max, 1)) * cap);
  return (
    <div className="cs-pips">
      {Array.from({ length: cap }, (_, i) => (
        <div
          key={i}
          className="cs-pip"
          style={i < filled ? { background: fill, borderColor: fill } : undefined}
        />
      ))}
    </div>
  );
}

/** A vital on the band (HP, Arcana, Willpower): "-", the value and its max, "+", and the pips. */
export function Vital({
  label,
  cur,
  max,
  fill,
  onChange,
}: {
  label: string;
  cur: number;
  max: number;
  fill: string;
  onChange: (v: number) => void;
}) {
  const { t } = useT();
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[13px] uppercase tracking-[0.16em] text-text-muted" style={{ fontFamily: "var(--font-heading)" }}>{label}</span>
        <div className="flex items-center gap-2">
          <button className="cs-step" aria-label={`${t("common.decrease")} ${label}`} onClick={() => onChange(Math.max(0, cur - 1))}>−</button>
          <span className="cs-num text-[20px] text-text-base min-w-[52px] text-center">{cur}<span className="text-[11px] text-text-faint">/{max}</span></span>
          <button className="cs-step" aria-label={`${t("common.increase")} ${label}`} onClick={() => onChange(Math.min(max, cur + 1))}>+</button>
        </div>
      </div>
      <Pips cur={cur} max={max} fill={fill} />
    </div>
  );
}
