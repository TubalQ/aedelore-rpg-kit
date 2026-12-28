// Stealing from companions. The rules are game data (the rules kind's
// `steal` block): 1D20 + the thief's skill (plus an attribute divided and
// rounded down, for the classes the block lists) against the base + the
// target's skill, never below the least DC. The values are the sheet's
// totals. A natural 20 always succeeds and a natural 1 always fails. The
// server rolls; the sheet only reads whether the button shows. An opened bag
// stays open for the block's bagOpenMinutes after the roll that opened it
// (`openedAt` in the thief's state, the database's clock); after that the
// try is spent.

import type { CharacterData, StealState } from "@/lib/schemas/character";
import type { RulesDefinition, StealRules } from "@/systems/types";
import { getAttributeTotal } from "./bonus-calc";

export const STEAL_DIE = 20;

/** The newest rolls the DM's theft log keeps per campaign; a failed roll its target has not seen stays as well. */
export const THEFT_LOG_KEEP = 50;

export { STEAL_STEPS, type StealStep } from "@/lib/schemas/steal";

/** One roll as the thief sees it: no DC. */
export interface StealRoll {
  natural: number;
  skill: number;
  bonus: number;
  total: number;
  success: boolean;
}

/** The game's steal rules, or null when the game has none (no button). */
export function stealRules(rules: RulesDefinition): StealRules | null {
  return rules.steal ?? null;
}

/** The thief's skill total. */
export function stealSkill(data: CharacterData, steal: StealRules): number {
  return getAttributeTotal(steal.skill, data);
}

/** The class bonus: the attribute's total divided and rounded down, for the listed classes only. */
export function stealBonus(data: CharacterData, steal: StealRules): number {
  if (!steal.bonusAttribute || !data.class || !steal.bonusClasses.includes(data.class)) return 0;
  return Math.floor(getAttributeTotal(steal.bonusAttribute, data) / steal.bonusDivisor);
}

/** Whether the character has enough of the skill to try at all (at least 1, whatever the block says). */
export function canSteal(data: CharacterData, steal: StealRules): boolean {
  return stealSkill(data, steal) >= Math.max(1, steal.minSkill);
}

/** What the thief must reach against this target. */
export function stealDc(target: CharacterData, steal: StealRules): number {
  return Math.max(steal.dcMin, steal.dcBase + getAttributeTotal(steal.against, target));
}

/** The roll's outcome: meeting the DC succeeds, a natural 20 always does and a natural 1 never. */
export function resolveSteal(natural: number, skill: number, bonus: number, dc: number): StealRoll {
  const total = natural + skill + bonus;
  const success = natural === STEAL_DIE ? true : natural === 1 ? false : total >= dc;
  return { natural, skill, bonus, total, success };
}

/**
 * How long an opened bag stays open when the rules set none: rules saved
 * before the field. The time itself is game data (`steal.bagOpenMinutes`).
 */
export const DEFAULT_BAG_OPEN_MINUTES = 5;

/**
 * The minutes an opened bag stays open: the rules' `bagOpenMinutes`, or
 * DEFAULT_BAG_OPEN_MINUTES, also for a game without steal rules (a bag
 * opened before they were removed still ends in time).
 */
export function bagOpenMinutes(steal: StealRules | null | undefined): number {
  return steal?.bagOpenMinutes ?? DEFAULT_BAG_OPEN_MINUTES;
}

/**
 * The milliseconds an opened bag has left at `nowMs`: 0 once `minutes` have
 * passed since `openedAt`, and 0 for a bag without a readable `openedAt` (one
 * opened before the time limit, which counts as expired). Never more than
 * the whole time, so an `openedAt` ahead of the clock does not stretch it.
 */
export function bagMsLeft(openedAt: string | undefined, minutes: number, nowMs: number): number {
  const at = openedAt ? Date.parse(openedAt) : Number.NaN;
  if (!Number.isFinite(at)) return 0;
  const whole = minutes * 60_000;
  return Math.max(0, Math.min(whole, at + whole - nowMs));
}

/** Whether the state is a bag that is open but whose time ran out at `nowMs`, and so is a spent try not yet written. */
export function bagExpired(state: StealState, minutes: number, nowMs: number): boolean {
  return !!state?.opened && !state.done && bagMsLeft(state.openedAt, minutes, nowMs) === 0;
}

/** The state as it counts at `nowMs`: an open bag whose time ran out is a spent try. */
export function stealStateAt(state: StealState, minutes: number, nowMs: number): StealState {
  return state && bagExpired(state, minutes, nowMs) ? { ...state, done: true } : state;
}

/** Whether the try counts as spent at `nowMs`: written so, or a bag whose time ran out. */
export function stealSpentAt(state: StealState, minutes: number, nowMs: number): boolean {
  return stealStateAt(state, minutes, nowMs)?.done === true;
}

/** How much less than the whole time a bag must have left (more than this) before the dialog says what is left: a bag just opened shows the whole time only. */
export const BAG_TIME_LEFT_SLACK_MS = 30_000;

/**
 * The whole minutes a bag has left, rounded up, when it is clearly less than
 * its whole time (a bag opened earlier, shown in another tab or device), or
 * null when the whole time is near enough. 1 means less than a minute.
 */
export function bagMinutesLeft(msLeft: number, minutes: number): number | null {
  if (msLeft <= 0 || msLeft >= minutes * 60_000 - BAG_TIME_LEFT_SLACK_MS) return null;
  return Math.max(1, Math.ceil(msLeft / 60_000));
}
