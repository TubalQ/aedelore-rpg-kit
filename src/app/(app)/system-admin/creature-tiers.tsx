"use client";

import type { CreatureTier } from "@/lib/schemas/system-data";
import { signed } from "@/lib/domain/creatures";
import { DiceBandInput, NullableNumber, NullableText, NumberBandInput, TextInput } from "./creature-inputs";

const blankTier: CreatureTier = {
  id: "",
  labelSv: "",
  labelEn: "",
  hp: null,
  armorHp: null,
  atk: null,
  damage: null,
  dodge: null,
  parry: null,
  toughness: null,
};

/** One line with a tier's bands, as the creature rows show it. */
export function tierBandText(tier: CreatureTier): string {
  const parts: string[] = [];
  parts.push(tier.hp ? `HP ${tier.hp.min}-${tier.hp.max}` : "no HP cap");
  if (tier.armorHp) parts.push(`armor HP ${tier.armorHp.min}-${tier.armorHp.max}`);
  if (tier.atk !== null) parts.push(`ATK ${signed(tier.atk)}`);
  if (tier.damage) parts.push(`damage ${tier.damage.min}-${tier.damage.max}`);
  const reactions = (["dodge", "parry", "toughness"] as const).filter((r) => tier[r] !== null).map((r) => `${r} ${signed(tier[r] ?? 0)}`);
  if (reactions.length) parts.push(`typical ${reactions.join(", ")}`);
  if (tier.note) parts.push(tier.note);
  return parts.join(" · ");
}

/** The threat tiers and their value bands, edited as a table. */
export function TierTable({ tiers, onChange }: { tiers: CreatureTier[]; onChange: (tiers: CreatureTier[]) => void }) {
  const set = (i: number, patch: Partial<CreatureTier>) => onChange(tiers.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[60rem] text-left text-xs text-text-muted">
          <thead>
            <tr>
              <th className="p-1">ID</th>
              <th className="p-1">Label (Svenska)</th>
              <th className="p-1">Label (English)</th>
              <th className="p-1">HP</th>
              <th className="p-1">Armor HP</th>
              <th className="p-1">ATK</th>
              <th className="p-1">Damage</th>
              <th className="p-1">Dodge</th>
              <th className="p-1">Parry</th>
              <th className="p-1">Toughness</th>
              <th className="p-1">Note</th>
              <th className="p-1" />
            </tr>
          </thead>
          <tbody>
            {tiers.map((t, i) => (
              <tr key={i} className="align-top">
                <td className="p-1"><TextInput label="ID" value={t.id} onChange={(id) => set(i, { id })} /></td>
                <td className="p-1"><TextInput label="Label (Svenska)" value={t.labelSv ?? ""} onChange={(labelSv) => set(i, { labelSv })} /></td>
                <td className="p-1"><TextInput label="Label (English)" value={t.labelEn ?? ""} onChange={(labelEn) => set(i, { labelEn })} /></td>
                <td className="w-28 p-1"><NumberBandInput label="HP" value={t.hp} onChange={(hp) => set(i, { hp })} /></td>
                <td className="w-28 p-1"><NumberBandInput label="Armor HP" value={t.armorHp} onChange={(armorHp) => set(i, { armorHp })} /></td>
                <td className="w-16 p-1"><NullableNumber label="ATK" value={t.atk} onChange={(atk) => set(i, { atk })} /></td>
                <td className="w-36 p-1"><DiceBandInput label="Damage" value={t.damage} onChange={(damage) => set(i, { damage })} /></td>
                <td className="w-16 p-1"><NullableNumber label="Dodge" value={t.dodge} onChange={(dodge) => set(i, { dodge })} /></td>
                <td className="w-16 p-1"><NullableNumber label="Parry" value={t.parry} onChange={(parry) => set(i, { parry })} /></td>
                <td className="w-16 p-1"><NullableNumber label="Toughness" value={t.toughness} onChange={(toughness) => set(i, { toughness })} /></td>
                <td className="p-1">
                  <NullableText label="Note" value={t.note ?? null} onChange={(note) => set(i, { note: note ?? undefined })} />
                </td>
                <td className="p-1">
                  <button type="button" className="text-text-muted hover:text-accent-red" onClick={() => onChange(tiers.filter((_, j) => j !== i))}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-text-faint">
        Empty HP means no HP cap: such a creature is beaten by its victory condition. Empty bands and reactions are not checked.
        Renaming an ID takes the creatures that have it along.
      </p>
      <button type="button" className="text-xs text-accent-gold hover:underline" onClick={() => onChange([...tiers, { ...blankTier }])}>
        + Add tier
      </button>
    </div>
  );
}
