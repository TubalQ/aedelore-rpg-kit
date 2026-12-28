"use client";

import { bonusesToStore, editableBonuses, wholeAmount } from "@/lib/system-admin/bonus-edit";
import type { StatBonus, StructuredBonuses } from "@/systems/types";
import { inputCls } from "./admin-styles";

const removeCls = "px-2 text-text-muted hover:text-accent-red";
const addCls = "text-xs text-accent-gold hover:underline";

/**
 * A race's, class's or religion's bonuses: rows of a whole number and a stat
 * picked from a dropdown ("+1 Strength"), and below them free-text notes that
 * the sheet counts for nothing ("Starting Gold: 10"). Any edit stores the
 * structured form, or text lines when `asLines` (the Void stages).
 */
export function BonusesInput({
  value,
  onChange,
  stats,
  asLines = false,
}: {
  value: unknown;
  onChange: (v: unknown) => void;
  stats: readonly string[];
  asLines?: boolean;
}) {
  const current = editableBonuses(value);
  const write = (next: Partial<StructuredBonuses>) => onChange(bonusesToStore({ ...current, ...next }, asLines));
  const setBonus = (i: number, patch: Partial<StatBonus>) =>
    write({ bonuses: current.bonuses.map((b, j) => (j === i ? { ...b, ...patch } : b)) });
  const setNote = (i: number, text: string) => write({ notes: current.notes.map((n, j) => (j === i ? text : n)) });

  return (
    <div className="space-y-1">
      {current.bonuses.map((b, i) => (
        <div key={`b${i}`} className="flex gap-1">
          <input
            type="number"
            step={1}
            aria-label="Value"
            className={`${inputCls} w-16`}
            value={b.value}
            onChange={(e) => setBonus(i, { value: wholeAmount(e.target.value) })}
          />
          <select aria-label="Stat" className={inputCls} value={b.stat} onChange={(e) => setBonus(i, { stat: e.target.value })}>
            <option value="">-</option>
            {b.stat && !stats.includes(b.stat) && <option value={b.stat}>{b.stat} (unknown)</option>}
            {stats.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <button type="button" className={removeCls} onClick={() => write({ bonuses: current.bonuses.filter((_, j) => j !== i) })}>
            ×
          </button>
        </div>
      ))}
      <button type="button" className={addCls} onClick={() => write({ bonuses: [...current.bonuses, { stat: stats[0] ?? "", value: 1 }] })}>
        + add bonus
      </button>

      {!asLines || current.notes.length > 0 ? (
        <div className="space-y-1 pt-1">
          <p className="text-xs text-text-faint">Notes (shown as written, never counted into the stats)</p>
          {current.notes.map((note, i) => (
            <div key={`n${i}`} className="flex gap-1">
              <input aria-label="Note" className={inputCls} value={note} onChange={(e) => setNote(i, e.target.value)} />
              <button type="button" className={removeCls} onClick={() => write({ notes: current.notes.filter((_, j) => j !== i) })}>
                ×
              </button>
            </div>
          ))}
          <button type="button" className={addCls} onClick={() => write({ notes: [...current.notes, ""] })}>
            + add note
          </button>
        </div>
      ) : null}
    </div>
  );
}
