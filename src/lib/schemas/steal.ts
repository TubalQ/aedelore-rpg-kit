// The two rolls of a theft: open the target's bag unnoticed, then take
// one thing out of it. Here, not in lib/domain/steal.ts, so the database
// schema can name them without loading the game rules.

export const STEAL_STEPS = ["open", "take"] as const;
export type StealStep = (typeof STEAL_STEPS)[number];
