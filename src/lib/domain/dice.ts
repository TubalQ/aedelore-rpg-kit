// Dice expressions like "1D6" or "d20" (count and sides), read the same way
// by the sheet's dice roller and by game data that names a roll (a rest's
// HP). The roll itself takes the random source, so the server rolls with
// crypto and a test with fixed numbers.

/** A dice expression: how many dice, and how many sides each. */
export interface Dice {
  count: number;
  sides: number;
}

/** "1D6", "2d4" or "d20" (one die) as count and sides, or null when it is not one. */
export function parseDice(expr: string): Dice | null {
  const match = /^(\d+)?[dD](\d+)$/.exec(expr.trim());
  if (!match) return null;
  return { count: parseInt(match[1] ?? "1", 10), sides: parseInt(match[2], 10) };
}

/** A die's result from 1 to `sides`. */
export type DieRoller = (sides: number) => number;

/** The sum of the dice, each rolled with `roll`. */
export function rollDice(dice: Dice, roll: DieRoller): number {
  let sum = 0;
  for (let i = 0; i < dice.count; i++) sum += roll(dice.sides);
  return sum;
}
