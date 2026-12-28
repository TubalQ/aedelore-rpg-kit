"use client";

import { useState } from "react";
import type { Creature, CreatureAttack, CreatureMorale, CreatureTier } from "@/lib/schemas/system-data";
import { creatureSvIssues, type BandIssue } from "@/lib/domain/creatures";
import { FieldInput } from "./field-input";
import type { OptionSources } from "./field-input";
import { inputCls, NullableNumber, NullableText, TextInput, WholeNumber } from "./creature-inputs";
import { tierBandText } from "./creature-tiers";
import { CreatureRowSv } from "./creature-row-sv";

const blankAttack: CreatureAttack = { name: "", atk: 0, damage: "1d6", range: 1, note: null };

function Label({ text, children, warn }: { text: string; children: React.ReactNode; warn?: boolean }) {
  return (
    <label className={`block text-xs ${warn ? "text-accent-gold" : "text-text-muted"}`}>
      {text}
      {warn && " (outside its tier)"}
      {children}
    </label>
  );
}

function TierSelect({
  value,
  tiers,
  onChange,
  label,
  allowNone,
}: {
  value: string | null;
  tiers: CreatureTier[];
  onChange: (v: string | null) => void;
  label: string;
  allowNone?: boolean;
}) {
  const known = tiers.some((t) => t.id === value);
  return (
    <select aria-label={label} className={inputCls} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      {allowNone && <option value="">-</option>}
      {value && !known && <option value={value}>{value} (unknown)</option>}
      {tiers.map((t) => (
        <option key={t.id} value={t.id}>
          {t.labelEn || t.id}
        </option>
      ))}
    </select>
  );
}

/** One creature's values, with its tier's bands and what falls outside them. */
export function CreatureRow({
  creature,
  tiers,
  morales,
  swarmSize,
  issues,
  sources,
  onChange,
}: {
  creature: Creature;
  tiers: CreatureTier[];
  morales: CreatureMorale[];
  swarmSize: number | null;
  issues: BandIssue[];
  sources: OptionSources;
  onChange: (c: Creature) => void;
}) {
  const tier = tiers.find((t) => t.id === creature.tier);
  const set = (patch: Partial<Creature>) => onChange({ ...creature, ...patch });
  // The armor's HP and Swedish name while its name is empty: backspacing the
  // name away and typing a new one keeps them.
  const [keptArmor, setKeptArmor] = useState<{ hp: number; nameSv?: string } | null>(null);
  const keptArmorHp = keptArmor?.hp ?? null;
  const setArmorName = (name: string | null) => {
    if (name === null) {
      if (creature.armor) setKeptArmor({ hp: creature.armor.hp, nameSv: creature.armor.nameSv });
      set({ armor: null });
      return;
    }
    const from = creature.armor ?? keptArmor;
    set({ armor: { name, ...(from?.nameSv ? { nameSv: from.nameSv } : {}), hp: from?.hp ?? 0 } });
    setKeptArmor(null);
  };
  const svIssues = creatureSvIssues(creature);
  const warned = (field: BandIssue["field"], attack?: number) =>
    issues.some((i) => i.severity === "warning" && i.field === field && (attack === undefined || i.attack === attack));
  const setAttack = (i: number, patch: Partial<CreatureAttack>) =>
    set({ attacks: creature.attacks.map((a, j) => (j === i ? { ...a, ...patch } : a)) });

  return (
    <div className="mt-3 space-y-3">
      {tier && <p className="rounded bg-bg-base px-2 py-1 text-xs text-text-muted">{tierBandText(tier)}</p>}
      {issues.length + svIssues.length > 0 && (
        <ul className="space-y-0.5 text-xs" role="status">
          {issues.map((i) => (
            <li key={`${i.field}-${i.attack ?? ""}`} className={i.severity === "warning" ? "text-accent-gold" : "text-text-faint"}>
              {i.severity === "warning" ? "Warning: " : "Note: "}
              {i.message}
            </li>
          ))}
          {svIssues.map((m) => (
            <li key={m} className="text-accent-gold">
              Warning: {m}
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Label text="Name"><TextInput label="Name" value={creature.name} onChange={(name) => set({ name })} /></Label>
        <Label text="Wiki page slug"><TextInput label="Wiki page slug" value={creature.slug} onChange={(slug) => set({ slug })} /></Label>
        <Label text="Tier"><TierSelect label="Tier" value={creature.tier} tiers={tiers} onChange={(t) => set({ tier: t ?? "" })} /></Label>
        <Label text={swarmSize === null ? "Swarm tier" : `Swarm tier (${swarmSize} or more)`}>
          <TierSelect label="Swarm tier" value={creature.swarmTier} tiers={tiers} allowNone onChange={(swarmTier) => set({ swarmTier })} />
        </Label>
        <Label text="HP (empty: none)" warn={warned("hp")}><NullableNumber label="HP" value={creature.hp} onChange={(hp) => set({ hp })} /></Label>
        <Label text="Armor (empty: none)">
          <NullableText
            label="Armor"
            value={creature.armor?.name ?? null}
            onChange={setArmorName}
          />
        </Label>
        <Label text={creature.armor ? "Armor HP" : "Armor HP (name the armor first)"} warn={warned("armorHp")}>
          <WholeNumber
            label="Armor HP"
            disabled={!creature.armor}
            value={creature.armor?.hp ?? keptArmorHp ?? 0}
            onChange={(hp) => set({ armor: creature.armor ? { ...creature.armor, hp } : null })}
          />
        </Label>
        <Label text="Morale">
          <select aria-label="Morale" className={inputCls} value={creature.morale} onChange={(e) => set({ morale: e.target.value })}>
            {!morales.some((m) => m.id === creature.morale) && <option value={creature.morale}>{creature.morale || "-"} (unknown)</option>}
            {morales.map((m) => (
              <option key={m.id} value={m.id}>
                {m.labelEn || m.id}
              </option>
            ))}
          </select>
        </Label>
      </div>
      <fieldset className="grid grid-cols-4 gap-3">
        <legend className="mb-1 text-xs text-text-muted">Reactions (empty block: no shield)</legend>
        {(["dodge", "parry", "toughness"] as const).map((r) => (
          <Label key={r} text={r}>
            <WholeNumber label={r} value={creature.reactions[r]} onChange={(v) => set({ reactions: { ...creature.reactions, [r]: v } })} />
          </Label>
        ))}
        <Label text="block">
          <NullableNumber label="block" value={creature.reactions.block} onChange={(block) => set({ reactions: { ...creature.reactions, block } })} />
        </Label>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-xs text-text-muted">Attacks</legend>
        {creature.attacks.map((a, i) => (
          <div key={i} className="grid grid-cols-2 gap-2 rounded border border-border/60 p-2 sm:grid-cols-6">
            <Label text="Name"><TextInput label="Attack name" value={a.name} onChange={(name) => setAttack(i, { name })} /></Label>
            <Label text="ATK" warn={warned("atk", i)}><WholeNumber label="ATK" value={a.atk} onChange={(atk) => setAttack(i, { atk })} /></Label>
            <Label text="Damage" warn={warned("damage", i)}><TextInput label="Damage" value={a.damage} onChange={(damage) => setAttack(i, { damage })} /></Label>
            <Label text="Range"><NullableNumber label="Range" value={a.range} onChange={(range) => setAttack(i, { range })} /></Label>
            <Label text="Note"><NullableText label="Attack note" value={a.note} onChange={(note) => setAttack(i, { note })} /></Label>
            <button
              type="button"
              className="self-end text-xs text-text-muted hover:text-accent-red"
              onClick={() => set({ attacks: creature.attacks.filter((_, j) => j !== i) })}
            >
              Delete attack
            </button>
          </div>
        ))}
        <button type="button" className="text-xs text-accent-gold hover:underline" onClick={() => set({ attacks: [...creature.attacks, { ...blankAttack }] })}>
          + Add attack
        </button>
      </fieldset>
      <div className="text-xs text-text-muted">
        Traits
        <FieldInput
          field={{ key: "traits", label: "Traits", type: "stringlist", itemLabel: "trait" }}
          value={creature.traits}
          sources={sources}
          onChange={(v) => set({ traits: Array.isArray(v) ? v.map(String) : [] })}
        />
      </div>
      <Label text="Victory condition (instead of HP; empty: none)" warn={warned("victory")}>
        <NullableText label="Victory condition" multiline value={creature.victory} onChange={(victory) => set({ victory })} />
      </Label>
      <CreatureRowSv creature={creature} sources={sources} set={set} setAttack={setAttack} />
    </div>
  );
}
