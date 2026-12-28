"use client";

import { useT } from "@/lib/i18n";
import type { EncounterEnemy } from "@/lib/schemas/session";

interface EnemyHpProps {
  enemy: EncounterEnemy;
  mode: "prep" | "play";
  disabled: boolean;
  /** `immediate`: a button in play saves at once. */
  onUpdate: (patch: Partial<EncounterEnemy>, immediate?: boolean) => void;
}

// HP and max HP are whole numbers (EncounterEnemySchema), and a save with a
// decimal or an unsafe integer is refused, so the inputs keep what is typed
// whole. No minimum: an enemy's HP may be typed below 0.
const wholeHp = (raw: string): number =>
  Math.min(Number.MAX_SAFE_INTEGER, Math.max(Number.MIN_SAFE_INTEGER, Math.trunc(Number(raw) || 0)));

/** An enemy's HP: minus, plus and max in play, HP and max to type in prep. */
export function EnemyHp({ enemy, mode, disabled, onUpdate }: EnemyHpProps) {
  const { t } = useT();
  return (
    <>
      {mode === "play" && (
        <div className="flex items-center gap-0.5">
          <button
            aria-label="−1 HP"
            onClick={() => onUpdate({ hp: Math.max(0, enemy.hp - 1) }, true)}
            disabled={disabled}
            className="rounded bg-bg-surface px-1 py-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-xs text-accent-red disabled:opacity-50"
          >
            −
          </button>
          <span className={`w-8 text-center text-xs font-mono ${
            enemy.maxHp > 0 && enemy.hp <= 0 ? "text-accent-red" :
            enemy.maxHp > 0 && enemy.hp <= enemy.maxHp * 0.25 ? "text-accent-red" :
            enemy.maxHp > 0 && enemy.hp <= enemy.maxHp * 0.5 ? "text-accent-gold" : "text-accent-green"
          }`}>
            {enemy.hp}
          </span>
          <span className="text-xs text-text-faint">/</span>
          <input
            type="number"
            value={enemy.maxHp}
            onChange={(e) => onUpdate({ maxHp: wholeHp(e.target.value) })}
            disabled={disabled}
            className="w-10 rounded border border-border bg-bg-base px-1 py-0.5 text-xs text-text-base disabled:opacity-50 focus:outline-none text-center"
          />
          <button
            aria-label="+1 HP"
            onClick={() => onUpdate({ hp: Math.min(enemy.maxHp, enemy.hp + 1) }, true)}
            disabled={disabled}
            className="rounded bg-bg-surface px-1 py-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-xs text-accent-green disabled:opacity-50"
          >
            +
          </button>
        </div>
      )}
      {mode === "prep" && (
        <>
          <input
            type="number"
            value={enemy.hp}
            onChange={(e) => onUpdate({ hp: wholeHp(e.target.value) })}
            disabled={disabled}
            className="w-12 rounded border border-border bg-bg-base px-1 py-0.5 text-xs text-text-base disabled:opacity-50 focus:outline-none"
            placeholder="HP" aria-label="HP"
          />
          <span className="text-xs text-text-faint">/</span>
          <input
            type="number"
            value={enemy.maxHp}
            onChange={(e) => onUpdate({ maxHp: wholeHp(e.target.value) })}
            disabled={disabled}
            className="w-12 rounded border border-border bg-bg-base px-1 py-0.5 text-xs text-text-base disabled:opacity-50 focus:outline-none"
            placeholder={t("encounter.maxHp")} aria-label={t("encounter.maxHp")}
          />
        </>
      )}
    </>
  );
}

/** How much HP an enemy has left, as a bar (play). */
export function EnemyHpBar({ enemy }: { enemy: EncounterEnemy }) {
  if (enemy.maxHp <= 0) return null;
  return (
    <div className="h-1.5 rounded-full bg-bg-surface overflow-hidden mt-0.5">
      <div
        className={`h-full rounded-full transition-all ${
          enemy.hp <= 0 ? "bg-text-faint" :
          enemy.hp / enemy.maxHp <= 0.25 ? "bg-accent-red" :
          enemy.hp / enemy.maxHp <= 0.5 ? "bg-accent-gold" : "bg-accent-green"
        }`}
        style={{ width: `${Math.max(0, Math.min(100, (enemy.hp / enemy.maxHp) * 100))}%` }}
      />
    </div>
  );
}
