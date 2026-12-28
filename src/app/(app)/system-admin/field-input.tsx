"use client";

import type { Field, OptionSource } from "./specs";
import { inputCls } from "./admin-styles";
import { BonusesInput } from "./bonuses-input";
import { NumberListInput, StringListInput } from "./stringlist-input";
import { ObjectListInput } from "./objectlist-input";
import { FieldRow } from "./field-row";

export type OptionSources = Record<OptionSource, string[]>;

function optionsFor(
  field: Extract<Field, { type: "select" }>,
  sources: OptionSources,
): string[] {
  return Array.isArray(field.options) ? field.options : sources[field.options];
}

/** Renders one field's editor. `value`/`onChange` operate on the field's value. */
export function FieldInput({
  field,
  value,
  onChange,
  sources,
}: {
  field: Field;
  value: unknown;
  onChange: (v: unknown) => void;
  sources: OptionSources;
}) {
  if (field.type === "text") {
    return (
      <input
        className={inputCls}
        value={(value as string) ?? ""}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }

  if (field.type === "number") {
    return (
      <input
        type="number"
        className={inputCls}
        value={Number(value ?? field.fallback ?? 0)}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    );
  }

  if (field.type === "select") {
    const opts = optionsFor(field, sources);
    const cur = (value as string) ?? "";
    return (
      <select className={inputCls} value={cur} onChange={(e) => onChange(e.target.value)}>
        <option value="">-</option>
        {/* keep a value that is no longer a valid option visible */}
        {cur && !opts.includes(cur) && <option value={cur}>{cur} (unknown)</option>}
        {opts.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  }

  if (field.type === "checkbox") {
    return (
      <input
        type="checkbox"
        className="ml-2 align-middle accent-[var(--color-accent-gold)]"
        checked={value === true}
        onChange={(e) => onChange(e.target.checked)}
      />
    );
  }

  if (field.type === "bonuses") {
    const stats = field.extraStats ? [...sources.attributes, ...field.extraStats] : sources.attributes;
    return <BonusesInput value={value} onChange={onChange} stats={stats} asLines={field.lines} />;
  }

  if (field.type === "textarea") {
    return (
      <textarea
        className={`${inputCls} min-h-[4rem]`}
        rows={3}
        value={(value as string) ?? ""}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }

  if (field.type === "stringlist") {
    return <StringListInput field={field} value={value} onChange={onChange} />;
  }

  if (field.type === "numberlist") {
    return <NumberListInput field={field} value={value} onChange={onChange} />;
  }

  if (field.type === "objectlist") {
    return <ObjectListInput field={field} value={value} onChange={onChange} sources={sources} />;
  }

  // object: render sub-fields
  const obj = (value as Record<string, unknown>) ?? {};
  return (
    <div className="grid grid-cols-2 gap-2 rounded border border-border/60 p-2">
      {field.fields.map((f) => (
        <FieldRow key={f.key} field={f} className="text-xs text-text-muted">
          <FieldInput
            field={f}
            value={obj[f.key]}
            onChange={(v) => onChange({ ...obj, [f.key]: v })}
            sources={sources}
          />
        </FieldRow>
      ))}
    </div>
  );
}
