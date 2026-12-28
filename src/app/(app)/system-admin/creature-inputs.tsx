"use client";

import { createContext, useContext, useEffect, useId, useState } from "react";

// Small inputs the creatures editor shares: a number that may be empty
// (null), and a band (min-max) that may be absent.

export const inputCls =
  "w-full rounded border border-border bg-bg-base px-2 py-1 text-sm text-text-base focus:border-accent-gold focus:outline-none";

/** A whole number, or null when the field is empty. */
export function NullableNumber({
  value,
  onChange,
  label,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  label: string;
}) {
  return (
    <input
      type="number"
      aria-label={label}
      className={inputCls}
      value={value ?? ""}
      onChange={(e) => onChange(readNumber(e.target.value))}
    />
  );
}

/** A whole number; an empty field reads as 0. */
export function WholeNumber({
  value,
  onChange,
  label,
  disabled = false,
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <input
      type="number"
      aria-label={label}
      className={`${inputCls} disabled:opacity-50`}
      disabled={disabled}
      value={value}
      onChange={(e) => onChange(readNumber(e.target.value) ?? 0)}
    />
  );
}

export function TextInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return <input aria-label={label} className={inputCls} value={value} onChange={(e) => onChange(e.target.value)} />;
}

/** Text, or null when the field is empty. */
export function NullableText({
  value,
  onChange,
  label,
  multiline = false,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  label: string;
  multiline?: boolean;
}) {
  const set = (raw: string) => onChange(raw.trim() === "" ? null : raw);
  return multiline ? (
    <textarea aria-label={label} rows={2} className={inputCls} value={value ?? ""} onChange={(e) => set(e.target.value)} />
  ) : (
    <input aria-label={label} className={inputCls} value={value ?? ""} onChange={(e) => set(e.target.value)} />
  );
}

const readNumber = (raw: string): number | null => (raw.trim() === "" ? null : Math.trunc(Number(raw)));
const readText = (raw: string): string | null => (raw.trim() === "" ? null : raw.trim());

/**
 * Two values, or none: both empty is no band (null). One empty is no band
 * either; the pair keeps it as typed and says so (see BandPair), so nothing
 * is filled in behind the admin's back.
 */
function joinBand<T>(min: T | null, max: T | null): { min: T; max: T } | null {
  return min !== null && max !== null ? { min, max } : null;
}

/**
 * Where a band pair reports that only one of its fields is filled in: the
 * editor lists it with its other problems, and saving waits until both
 * fields are filled in or both are empty.
 */
export const BandProblems = createContext<(id: string, problem: string | null) => void>(() => {});

/**
 * A min and a max field edited as raw text while focus is in the pair, and
 * handed on as one band when focus leaves it.
 */
function BandPair({
  min,
  max,
  type,
  label,
  onCommit,
}: {
  min: string;
  max: string;
  type: "number" | "text";
  label: string;
  onCommit: (min: string, max: string) => void;
}) {
  const id = useId();
  const report = useContext(BandProblems);
  const [draft, setDraft] = useState<{ min: string; max: string } | null>(null);
  const [half, setHalf] = useState<{ min: string; max: string } | null>(null);
  const shown = draft ?? half ?? { min, max };
  const problem = half ? `${label}: fill in both min and max, or clear both.` : null;
  useEffect(() => {
    report(id, problem);
    return () => report(id, null);
  }, [id, problem, report]);

  const leave = (e: React.FocusEvent<HTMLSpanElement>) => {
    if (!draft || e.currentTarget.contains(e.relatedTarget)) return;
    setDraft(null);
    // One field filled in is not a band: keep it as typed and say so.
    if ((draft.min.trim() === "") !== (draft.max.trim() === "")) {
      setHalf(draft);
      return;
    }
    setHalf(null);
    onCommit(draft.min, draft.max);
  };
  const field = (side: "min" | "max") => (
    <input
      type={type}
      aria-label={`${label} ${side}`}
      aria-invalid={half !== null && shown[side].trim() === ""}
      className={`${inputCls} aria-invalid:border-accent-red`}
      value={shown[side]}
      onChange={(e) => setDraft({ ...shown, [side]: e.target.value })}
    />
  );
  return (
    <span className="flex flex-col gap-0.5" onBlur={leave}>
      <span className="flex items-center gap-1">
        {field("min")}
        <span className="text-text-faint">-</span>
        {field("max")}
      </span>
      {problem && <span className="text-[10px] text-accent-red" role="alert">Fill in both, or clear both.</span>}
    </span>
  );
}

type NumberBand = { min: number; max: number } | null;
type DiceBand = { min: string; max: string } | null;

/** A band of whole numbers (HP 6-12), or none. */
export function NumberBandInput({ value, onChange, label }: { value: NumberBand; onChange: (v: NumberBand) => void; label: string }) {
  return (
    <BandPair
      type="number"
      label={label}
      min={value ? String(value.min) : ""}
      max={value ? String(value.max) : ""}
      onCommit={(min, max) => onChange(joinBand(readNumber(min), readNumber(max)))}
    />
  );
}

/** A band of dice (1d4-1d6), or none. */
export function DiceBandInput({ value, onChange, label }: { value: DiceBand; onChange: (v: DiceBand) => void; label: string }) {
  return (
    <BandPair
      type="text"
      label={label}
      min={value?.min ?? ""}
      max={value?.max ?? ""}
      onCommit={(min, max) => onChange(joinBand(readText(min), readText(max)))}
    />
  );
}
