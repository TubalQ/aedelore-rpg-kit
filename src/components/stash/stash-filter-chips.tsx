"use client";

import { cn } from "@/lib/utils/cn";

interface FilterChipsProps<T extends string> {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  labelOf: (option: T) => string;
}

/** A row of toggle chips that picks one of `options` (the stash page's filters). */
export function FilterChips<T extends string>({ label, options, value, onChange, labelOf }: FilterChipsProps<T>) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className={cn(
            "min-h-9 rounded-full border px-3 text-xs transition-colors",
            value === option ? "border-accent-gold bg-accent-gold/15 text-accent-gold" : "border-border text-text-muted hover:text-text-base",
          )}
        >
          {labelOf(option)}
        </button>
      ))}
    </div>
  );
}
