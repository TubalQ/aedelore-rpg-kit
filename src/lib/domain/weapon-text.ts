// How a weapon's values are written in the read-only views (the DM's build
// view, the player's sheet). An empty value is left out instead of leaving a
// lone "+" or a dangling comma behind.

/** A stored attack bonus as written: "2" becomes "+2", "+1" and "-1" stay, empty gives "". */
export function signedBonus(bonus: string): string {
  const s = bonus.trim();
  return /^\d/.test(s) ? `+${s}` : s;
}

/** "1d6, +2": the weapon's damage and attack bonus that are filled in, "" when neither is. */
export function weaponDamageBonus(w: { damage: string; bonus: string }): string {
  return [w.damage.trim(), signedBonus(w.bonus)].filter(Boolean).join(", ");
}
