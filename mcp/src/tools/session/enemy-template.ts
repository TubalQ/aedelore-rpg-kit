// Enemies copied from a template (a campaign enemy template in the stash, or
// a bestiary creature) into an encounter. The MCP is built on its own and
// cannot import the app's src/lib/session/enemy-template.ts, so the numbering
// is a copy of the app's; the app's tests run the same cases against both.
// The fields of a creature as an enemy come from the app
// (/api/creatures/:slug/enemy), so they are made in one place.

/** Mirrors the app's StashEnemySchema keys (/api/contracts enemyTemplateFields). */
export const ENEMY_TEMPLATE_FIELDS = ["name", "maxHp", "role", "disposition", "armor", "weapon", "atkBonus", "dmg", "notes"] as const;

const NUMBERED = /^(.*\S)\s+(\d+)$/;
const norm = (s: string): string => s.trim().toLowerCase();

/** An enemy as the numbering sees it: its name and, for a bestiary copy, its creature's slug. */
export type NamedEnemy = { name: string; creature?: unknown; templateId?: unknown };

/**
 * The names `count` new enemies called `base` get in an encounter that has
 * `existing`: a lone one gets no number, several new ones are numbered from 1,
 * and with enemies of that name there the new ones continue after them,
 * counting both the numbered and the unnumbered ones. Copies of a bestiary
 * `creature` count by its slug too, whatever language their names are in
 * ("Varg" after "Wolf 1, Wolf 2" is "Varg 3"). Existing enemies keep their
 * names.
 */
export function nextEnemyNames(base: string, count: number, existing: readonly NamedEnemy[], creature?: string): string[] {
  const name = base.trim();
  const key = norm(name);
  let same = 0;
  let highest = 0;
  for (const e of existing) {
    if (norm(e.name) === key) {
      same += 1;
      continue;
    }
    const m = NUMBERED.exec(e.name.trim());
    const copy = creature !== undefined && !e.templateId && e.creature === creature;
    if ((m && norm(m[1]) === key) || copy) {
      same += 1;
      if (m) highest = Math.max(highest, Number(m[2]));
    }
  }
  if (same === 0 && count === 1) return [name];
  const start = same === 0 ? 1 : Math.max(highest, same) + 1;
  return Array.from({ length: count }, (_, i) => `${name} ${start + i}`);
}

/**
 * Where copies came from: a stash template or a bestiary creature (with the
 * revision of its stat row the app gave), and when the source last changed.
 */
export type EnemySource =
  | { templateId: number; templateAt: string | null }
  | { creature: string; creatureRev: string | null; templateAt: string | null };

/** `count` copies of a template with full HP, fighting, numbered after `existing`. */
export function enemyCopies(
  template: Record<string, unknown>,
  count: number,
  existing: readonly NamedEnemy[],
  source: EnemySource,
): Record<string, unknown>[] {
  const fields = Object.fromEntries(ENEMY_TEMPLATE_FIELDS.map((k) => [k, template[k] ?? (k === "maxHp" ? 0 : "")]));
  const maxHp = Number(fields.maxHp) || 0;
  const creature = "creature" in source ? source.creature : undefined;
  return nextEnemyNames(String(fields.name ?? ""), count, existing, creature).map((name) => ({
    ...fields,
    ...source,
    name,
    maxHp,
    hp: maxHp,
    status: "fighting",
  }));
}
