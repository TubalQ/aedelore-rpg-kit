"use client";

import type { Creature, CreatureAttack } from "@/lib/schemas/system-data";
import { FieldInput, type OptionSources } from "./field-input";
import { inputCls } from "./creature-inputs";

// A creature's Swedish texts: its name, armor name, each attack's name and
// note, the traits and the victory condition. Each is optional; a blank one is
// left out of the stored value (never stored as ""), and Swedish readers then
// see the English text. The Swedish traits replace the English list whole.

/** Text that is left out (undefined) when it is blank. */
function SvText({
  label,
  value,
  onChange,
  multiline = false,
  disabled = false,
  hint,
}: {
  label: string;
  /** Said after the label, not part of the field's name. */
  hint?: string;
  value: string | undefined;
  onChange: (v: string | undefined) => void;
  multiline?: boolean;
  disabled?: boolean;
}) {
  const set = (raw: string) => onChange(raw.trim() === "" ? undefined : raw);
  return (
    <label className="block text-xs text-text-muted">
      {label}
      {hint && ` ${hint}`}
      {multiline ? (
        <textarea aria-label={label} rows={2} className={inputCls} value={value ?? ""} onChange={(e) => set(e.target.value)} />
      ) : (
        <input aria-label={label} className={`${inputCls} disabled:opacity-50`} disabled={disabled} value={value ?? ""} onChange={(e) => set(e.target.value)} />
      )}
    </label>
  );
}

export function CreatureRowSv({
  creature,
  sources,
  set,
  setAttack,
}: {
  creature: Creature;
  sources: OptionSources;
  set: (patch: Partial<Creature>) => void;
  setAttack: (i: number, patch: Partial<CreatureAttack>) => void;
}) {
  return (
    <fieldset className="space-y-2 rounded border border-border/60 p-2">
      <legend className="px-1 text-xs text-text-muted">Swedish (Svenska): empty shows the English text</legend>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SvText label="Name (Svenska)" value={creature.nameSv} onChange={(nameSv) => set({ nameSv })} />
        <SvText
          label="Armor name (Svenska)"
          hint={creature.armor ? undefined : "(name the armor first)"}
          disabled={!creature.armor}
          value={creature.armor?.nameSv}
          onChange={(nameSv) => set({ armor: creature.armor ? { ...creature.armor, nameSv } : null })}
        />
      </div>
      {creature.attacks.map((a, i) => (
        <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <SvText label={`${a.name || `Attack ${i + 1}`}: name (Svenska)`} value={a.nameSv} onChange={(nameSv) => setAttack(i, { nameSv })} />
          <SvText label={`${a.name || `Attack ${i + 1}`}: note (Svenska)`} value={a.noteSv} onChange={(noteSv) => setAttack(i, { noteSv })} />
        </div>
      ))}
      <div className="text-xs text-text-muted">
        Traits (Svenska): they replace the English list whole
        <FieldInput
          field={{ key: "traitsSv", label: "Traits (Svenska)", type: "stringlist", itemLabel: "Swedish trait" }}
          value={creature.traitsSv ?? []}
          sources={sources}
          onChange={(v) => {
            const list = Array.isArray(v) ? v.map(String) : [];
            set({ traitsSv: list.length ? list : undefined });
          }}
        />
      </div>
      <SvText label="Victory condition (Svenska)" multiline value={creature.victorySv} onChange={(victorySv) => set({ victorySv })} />
    </fieldset>
  );
}
