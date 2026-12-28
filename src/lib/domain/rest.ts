// A short or a long rest: what it gives back is game data (the rules
// kind's `rest` block), and Willpower comes from willpower.longRestGain on a
// long rest. One function serves the sheet's preview (no roll yet) and the
// server, which rolls and saves under a row lock.

import type { CharacterData } from "@/lib/schemas/character";
import type { RestKindRules, RulesDefinition, TransformDefinition } from "@/systems/types";
import { parseDice, rollDice, type DieRoller } from "./dice";

export const REST_KINDS = ["short", "long"] as const;
export type RestKind = (typeof REST_KINDS)[number];

/** Why a character cannot rest now: it bleeds, is transformed, or is down at 0 HP. */
export type RestRefusal = "bleeding" | "transformed" | "down";

/** The values a rest changes. */
export type RestField = "hp" | "arcana" | "weakened" | "willpower" | "charges";

/** One value a rest changes; `to` is null in a preview while its roll is still to come. */
export interface RestChange {
  field: RestField;
  from: number;
  to: number | null;
  /** The HP roll ("1D6"): its dice in a preview, and what it gave after the rest. */
  dice?: string;
  rolled?: number;
  /** The most it can reach (HP and Arcana: the character's max). */
  max?: number;
}

export type RestOutcome =
  | { ok: false; refusal: RestRefusal }
  | { ok: true; changes: RestChange[]; patch: Partial<Pick<CharacterData, "hp" | "arcana" | "weakened" | "willpower" | "transformState">> };

type RestData = Pick<CharacterData, "hp" | "maxHp" | "arcana" | "maxArcana" | "weakened" | "willpower" | "bleed" | "transformState">;

/** The rest's rules, or null when the game has not set rests (no buttons). */
export function restRules(rules: RulesDefinition, kind: RestKind): RestKindRules | null {
  return rules.rest ? rules.rest[kind] : null;
}

/**
 * The character's class's transforms (wildshape), or undefined for a class
 * without: the sheet reads them with getTransformsForClass, the server from
 * the loaded system.
 */
export type ClassTransforms = Pick<TransformDefinition, "forms"> | undefined;

/**
 * Why the character cannot rest, or null. A character is transformed only
 * in a form its class has, as the sheet and the bonuses read it: a form key
 * left over from another class, which no Revert can clear, does not count.
 */
export function restRefusal(data: RestData, rules: RulesDefinition, transforms?: ClassTransforms): RestRefusal | null {
  if (rules.rest?.bleedingBlocks && data.bleed > 0) return "bleeding";
  if (isTransformed(data, transforms)) return "transformed";
  if (data.hp <= 0) return "down";
  return null;
}

/**
 * Whether the character is in a form of its class (wildshape), whose HP are
 * the form's: a rest and a potion wait until it reverts. A form key left over
 * from another class, which no Revert can clear, does not count.
 */
export function isTransformed(data: Pick<CharacterData, "transformState">, transforms?: ClassTransforms): boolean {
  const active = data.transformState.active;
  return active !== null && !!transforms && Object.hasOwn(transforms.forms, active);
}

/**
 * What a rest does to the character, whose class has `transforms` (undefined
 * for none). With `roll` the HP dice are rolled (the
 * server); without, the HP change is a preview with `to` null (the sheet's
 * confirmation). Nothing goes above a max or below 0, and nothing a
 * character already has above a max is lowered.
 */
export function computeRest(data: RestData, kind: RestKind, rules: RulesDefinition, transforms: ClassTransforms, roll?: DieRoller): RestOutcome | null {
  const r = restRules(rules, kind);
  if (!r) return null;
  const refusal = restRefusal(data, rules, transforms);
  if (refusal) return { ok: false, refusal };

  const changes: RestChange[] = [];
  const patch: Extract<RestOutcome, { ok: true }>["patch"] = {};
  const raise = (from: number, to: number) => Math.max(from, to);

  // HP: to full, or a roll up to the max.
  if (data.hp < data.maxHp) {
    if (r.hpFull) {
      changes.push({ field: "hp", from: data.hp, to: data.maxHp, max: data.maxHp });
      patch.hp = data.maxHp;
    } else {
      const dice = parseDice(r.hpDice);
      if (dice) {
        if (roll) {
          const rolled = rollDice(dice, roll);
          const to = Math.min(data.maxHp, data.hp + rolled);
          changes.push({ field: "hp", from: data.hp, to, dice: r.hpDice, rolled, max: data.maxHp });
          patch.hp = to;
        } else {
          changes.push({ field: "hp", from: data.hp, to: null, dice: r.hpDice, max: data.maxHp });
        }
      }
    }
  }

  // Arcana, for a character that has it.
  if (data.maxArcana > 0 && data.arcana < data.maxArcana && (r.arcanaFull || r.arcanaGain > 0)) {
    const to = r.arcanaFull ? data.maxArcana : Math.min(data.maxArcana, data.arcana + r.arcanaGain);
    changes.push({ field: "arcana", from: data.arcana, to, max: data.maxArcana });
    patch.arcana = to;
  }

  // Weakened counts up from 0: a rest takes it down.
  if (data.weakened > 0 && (r.weakenedClear || r.weakenedDown > 0)) {
    const to = r.weakenedClear ? 0 : Math.max(0, data.weakened - r.weakenedDown);
    changes.push({ field: "weakened", from: data.weakened, to });
    patch.weakened = to;
  }

  // Willpower on a long rest (willpower.longRestGain, up to its max).
  if (kind === "long" && rules.willpower.longRestGain > 0) {
    const to = raise(data.willpower, Math.min(rules.willpower.max, data.willpower + rules.willpower.longRestGain));
    if (to !== data.willpower) {
      changes.push({ field: "willpower", from: data.willpower, to, max: rules.willpower.max });
      patch.willpower = to;
    }
  }

  // The transform charges (wildshape), for a class that has transforms.
  const state = data.transformState;
  if (r.refillTransforms && transforms && state.charges < state.maxCharges) {
    changes.push({ field: "charges", from: state.charges, to: state.maxCharges, max: state.maxCharges });
    patch.transformState = { ...state, charges: state.maxCharges };
  }

  return { ok: true, changes, patch };
}
