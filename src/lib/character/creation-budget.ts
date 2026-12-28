import type { ApiErrorCode, ApiErrorParams } from "@/lib/api/error-codes";
import type { LockStep } from "@/lib/schemas/character";
import { creationPointsUsed, type StatMap } from "./attribute-points";

/** The creation rules from the game data (attributes kind and the class's slots). */
export interface CreationRules {
  freePointsTotal: number;
  maxPointsPerField: number;
  /** The class's ability slots, or undefined when the class is not in the data. */
  spellSlots: number | undefined;
  /** A stat's name in each language, for the refusal's text. */
  statLabel: (map: StatMap, name: string) => { en: string; sv: string };
}

/** What the lock check reads from the character, as stored. */
export interface LockCandidate {
  attributes: Record<string, number>;
  skills: Record<string, number>;
  spells: readonly { name: string; selected: boolean }[];
  xpSpent: number;
  inCampaign: boolean;
}

export interface CreationRefusal {
  code: ApiErrorCode;
  params: ApiErrorParams;
}

/** The ability names chosen, each counted once (the sheet counts them so). */
export function chosenAbilities(spells: readonly { name: string; selected: boolean }[]): number {
  return new Set(spells.filter((s) => s.selected && s.name !== "").map((s) => s.name)).size;
}

/**
 * Why the owner may not lock this creation step, or null when the lock may go
 * through. The points step is checked while no XP is spent: points bought
 * with XP go past the creation limits by design. Abilities are always checked,
 * since XP buys no slots. In a campaign the text says the DM can lock, as the
 * DM may have given the points.
 */
export function creationLockRefusal(step: LockStep, c: LockCandidate, rules: CreationRules): CreationRefusal | null {
  if (step === "attributes" && c.xpSpent === 0) {
    for (const map of ["attributes", "skills"] as const) {
      for (const [name, value] of Object.entries(c[map])) {
        if (value > rules.maxPointsPerField) {
          const label = rules.statLabel(map, name);
          return {
            code: c.inCampaign ? "creationOverCapDm" : "creationOverCap",
            params: { field: label.en, fieldSv: label.sv, value, cap: rules.maxPointsPerField },
          };
        }
      }
    }
    const used = creationPointsUsed(c.attributes, c.skills);
    if (used > rules.freePointsTotal) {
      return { code: c.inCampaign ? "creationOverBudgetDm" : "creationOverBudget", params: { used, budget: rules.freePointsTotal } };
    }
  }
  if (step === "abilities" && rules.spellSlots !== undefined) {
    const count = chosenAbilities(c.spells);
    if (count > rules.spellSlots) {
      return { code: c.inCampaign ? "creationTooManyAbilitiesDm" : "creationTooManyAbilities", params: { count, slots: rules.spellSlots } };
    }
  }
  return null;
}

/**
 * The points a character holds past what it may have: the free creation
 * points plus the points its spent XP bought. Null when it holds no more.
 * Points a DM gave without XP (in this or another campaign) show here.
 */
export function pointsOverBudget(
  attributes: Record<string, number>,
  skills: Record<string, number>,
  xpSpent: number,
  rules: { freePointsTotal: number; xpPerPoint: number },
): { points: number; budget: number; bought: number } | null {
  const points = creationPointsUsed(attributes, skills);
  const bought = rules.xpPerPoint > 0 ? Math.floor(xpSpent / rules.xpPerPoint) : 0;
  const budget = rules.freePointsTotal + bought;
  return points > budget ? { points, budget, bought } : null;
}
