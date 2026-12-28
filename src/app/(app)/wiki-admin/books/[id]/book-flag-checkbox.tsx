"use client";

import { useId } from "react";

type Props = {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
};

/** One of a book's yes/no settings in the wiki admin, with its hint below. */
export function BookFlagCheckbox({ label, hint, checked, onChange }: Props) {
  const hintId = useId();
  return (
    <div>
      <label className="flex items-center gap-2 text-sm text-text-base">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-describedby={hintId}
          className="h-4 w-4 accent-[var(--color-accent-gold)]"
        />
        {label}
      </label>
      <p id={hintId} className="mt-1 text-xs text-text-muted">{hint}</p>
    </div>
  );
}
