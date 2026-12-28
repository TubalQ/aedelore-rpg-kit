"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n";

/**
 * One cell of the band's counters (bleed, weakened, the purse's coins), with
 * a warning at the max. A `typed` counter takes an amount typed in as well,
 * kept within 0 and the max when it is set (Enter or leaving the field).
 */
export function Counter({
  label,
  value,
  max,
  color,
  warn,
  typed,
  onChange,
}: {
  label: string;
  value: number;
  max: number;
  color: string;
  warn?: string;
  typed?: boolean;
  onChange: (v: number) => void;
}) {
  const { t } = useT();
  // A step at 0 or at the max changes nothing, and saves nothing.
  const step = (v: number) => {
    if (v !== value) onChange(v);
  };
  return (
    <div className="px-2.5 py-2 border-r border-b border-[color:var(--cs-line-soft)] flex flex-col gap-1 [&:nth-child(2n)]:border-r-0 [&:nth-last-child(-n+2)]:border-b-0">
      <span className="text-[9px] uppercase tracking-[0.2em] text-text-faint" style={{ fontFamily: "var(--font-heading)" }}>{label}</span>
      <div className="flex items-center gap-2">
        {typed ? (
          <AmountInput label={t("overview.amount", { label })} value={value} max={max} color={color} onChange={onChange} />
        ) : (
          <span className="cs-num text-[21px] min-w-[22px]" style={{ color }}>{value}</span>
        )}
        <span className="ml-auto flex gap-1.5">
          <button className="cs-mini-step border border-border text-text-muted text-sm leading-none hover:border-[color:var(--cs-gold-rule)] hover:text-[color:var(--cs-gold-bright)]" aria-label={`${t("common.decrease")} ${label}`} onClick={() => step(Math.max(0, value - 1))}>−</button>
          <button className="cs-mini-step border border-border text-text-muted text-sm leading-none hover:border-[color:var(--cs-gold-rule)] hover:text-[color:var(--cs-gold-bright)]" aria-label={`${t("common.increase")} ${label}`} onClick={() => step(Math.min(max, value + 1))}>+</button>
        </span>
      </div>
      {warn && value >= max && <span className="text-[9px] text-[color:var(--cs-danger)]">{warn}</span>}
    </div>
  );
}

/**
 * The typed amount: what is being typed until it is set, then the value
 * again. The amount counts as a change from the value the typing began at:
 * money the DM or the AI added meanwhile stays, as with minus and plus.
 */
function AmountInput({ label, value, max, color, onChange }: { label: string; value: number; max: number; color: string; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  // The value the typing began at.
  const startedAt = useRef(value);
  // Escape leaves the field without setting what was typed.
  const cancelled = useRef(false);
  // The click that focused the field keeps the whole amount selected
  // (Safari clears a selection made on focus at the mouseup).
  const keepSelection = useRef(false);

  // A new value while the field is focused, nothing typed yet: the whole
  // amount stays selected, so typing replaces it.
  useEffect(() => {
    const el = input.current;
    if (el && draft === null && document.activeElement === el) el.select();
  }, [value, draft]);

  function commit() {
    const was = cancelled.current;
    cancelled.current = false;
    if (draft === null || was) {
      setDraft(null);
      return;
    }
    setDraft(null);
    const n = Number.parseInt(draft, 10);
    if (Number.isNaN(n)) return;
    const clamp = (v: number) => Math.min(max, Math.max(0, v));
    const v = clamp(value + (clamp(n) - startedAt.current));
    if (v !== value) onChange(v);
  }
  return (
    <input
      ref={input}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      aria-label={label}
      className="cs-num w-full min-w-[22px] max-w-[5.5rem] border border-transparent bg-transparent px-0.5 text-[21px] leading-tight hover:border-border focus:border-accent-gold/50 focus:outline-none"
      style={{ color }}
      value={draft ?? String(value)}
      onFocus={(e) => {
        keepSelection.current = true;
        e.currentTarget.select();
      }}
      onMouseUp={(e) => {
        if (keepSelection.current) e.preventDefault();
        keepSelection.current = false;
      }}
      onChange={(e) => {
        if (draft === null) startedAt.current = value;
        setDraft(e.target.value.replace(/[^0-9]/g, ""));
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
    />
  );
}
