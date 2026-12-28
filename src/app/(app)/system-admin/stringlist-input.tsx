"use client";

import type { Field } from "./specs";
import { inputCls } from "./admin-styles";

/** A list of plain strings, one input per item. */
export function StringListInput({
  field,
  value,
  onChange,
}: {
  field: Extract<Field, { type: "stringlist" }>;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const items = (value as string[]) ?? [];
  const commit = (next: string[]) => onChange(next);
  return (
    <div className="space-y-1">
      {items.map((item, i) => (
        <div key={i} className="flex gap-1">
          <input
            className={inputCls}
            aria-label={`${field.itemLabel ?? "item"} ${i + 1}`}
            value={item ?? ""}
            onChange={(e) => {
              const next = [...items];
              next[i] = e.target.value;
              commit(next);
            }}
          />
          <button
            type="button"
            className="px-2 text-text-muted hover:text-accent-red"
            aria-label={`Remove ${field.itemLabel ?? "item"} ${i + 1}`}
            onClick={() => commit(items.filter((_, j) => j !== i))}
          >
            ×
          </button>
        </div>
      ))}
      <button
        type="button"
        className="text-xs text-accent-gold hover:underline"
        onClick={() => commit([...items, ""])}
      >
        + Add {field.itemLabel ?? "item"}
      </button>
    </div>
  );
}

/** A list of whole numbers, one input per item (the rules block's food values). */
export function NumberListInput({
  field,
  value,
  onChange,
}: {
  field: Extract<Field, { type: "numberlist" }>;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const items = Array.isArray(value) ? (value as number[]) : [];
  return (
    <div className="flex flex-wrap gap-1">
      {items.map((item, i) => (
        <span key={i} className="flex gap-1">
          <input
            type="number"
            className={`${inputCls} w-20`}
            aria-label={`${field.itemLabel ?? "value"} ${i + 1}`}
            value={Number(item ?? 0)}
            onChange={(e) => onChange(items.map((v, j) => (j === i ? Number(e.target.value) : v)))}
          />
          <button
            type="button"
            className="px-2 text-text-muted hover:text-accent-red"
            onClick={() => onChange(items.filter((_, j) => j !== i))}
          >
            ×
          </button>
        </span>
      ))}
      <button type="button" className="text-xs text-accent-gold hover:underline" onClick={() => onChange([...items, 0])}>
        + Add {field.itemLabel ?? "value"}
      </button>
    </div>
  );
}
