// Delar som utrustningens rullistor har gemensamt (equipment-selects.tsx).

export const SELECT_CLS =
  "min-w-0 rounded border border-border bg-bg-base px-1.5 py-1 text-xs text-text-base disabled:opacity-50 focus:outline-none";

export interface SelectProps {
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
  className?: string;
  /** Lets a separate label point at the control (htmlFor). */
  id?: string;
}

/** A stored value the list does not know, kept as its own option marked "(?)". */
export function LegacyOption({ value, known }: { value: string; known: readonly string[] }) {
  if (!value || known.includes(value)) return null;
  return <option value={value}>{value} (?)</option>;
}
