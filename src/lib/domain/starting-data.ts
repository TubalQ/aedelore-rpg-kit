import type { CharacterData } from "@/lib/schemas/character";
import { RACES, type Race } from "./races";
import { CLASSES, type CharacterClass } from "./classes";
import { ARMOR, SHIELDS } from "./armor";
import { getWeapon } from "./weapons";
import { RELIGIONS } from "./religions";
import { getRules, startingFood, type AboveMax } from "./rules";
import { bonusTotalFor, WORTHINESS_BONUS_STAT } from "./rule-bonuses";
import { resetPotions, startingPotions } from "./potions";

/** The "+N Worthiness" / "-N Worthiness" bonuses of a religion. */
function religionWorthiness(religion: string | null | undefined): number {
  if (!religion) return 0;
  return bonusTotalFor(RELIGIONS[religion]?.bonuses, WORTHINESS_BONUS_STAT);
}

export function computeStartingStats(
  race: Race | null,
  cls: CharacterClass | null,
  religion?: string | null,
): Partial<CharacterData> {
  // A race or class can be renamed or removed in the system editor:
  // an unknown one contributes nothing instead of throwing.
  const raceEquip = race ? (RACES[race]?.startingEquipment ?? null) : null;
  const classEquip = cls ? (CLASSES[cls]?.startingEquipment ?? null) : null;

  const baseHp = raceEquip?.hp ?? 0;
  const hpBonus = classEquip?.hpBonus ?? 0;
  const totalHp = baseHp + hpBonus;

  // The religion's worthiness counts too, and the start stays on the
  // scale of the rules block (22 of 72 race and class pairs started above +10).
  const rules = getRules();
  const worthiness = Math.max(
    rules.worthiness.min,
    Math.min(rules.worthiness.max, (raceEquip?.worthiness ?? 0) + (classEquip?.worthiness ?? 0) + religionWorthiness(religion)),
  );
  const gold = Math.min(rules.gold.max, classEquip?.gold ?? 0);
  // Food is the size of the food die, the larger of the race's and the
  // class's ("1D6", "1D10"); 0 is "not set".
  const food = startingFood([raceEquip?.food, classEquip?.food], rules.food.values);

  const result: Partial<CharacterData> = {
    hp: totalHp,
    maxHp: totalHp,
    worthiness,
    gold,
    // A new sheet's starting money is gold only. A new race or class on
    // an existing sheet changes the gold by the difference instead and keeps
    // silver and copper (goldForNewChoice, statsForNewChoice).
    silver: 0,
    copper: 0,
    food,
    // Every character's potions, and the class's own (a class-only potion).
    potions: startingPotions(cls),
  };

  return { ...result, ...classArcana(cls) };
}

/** The arcana and max arcana a character of `cls` starts with; 0 and 0 without a class (or one the game no longer has). */
export function classArcana(cls: CharacterClass | null): Pick<CharacterData, "arcana" | "maxArcana"> {
  const clsData = cls ? CLASSES[cls] : undefined;
  if (!clsData) return { arcana: 0, maxArcana: 0 };
  // A class row stored before the schema refused a start above the max
  // still starts within it (0 is no max).
  const arcana = clsData.arcanaMax > 0 ? Math.min(clsData.arcanaStart, clsData.arcanaMax) : clsData.arcanaStart;
  return { arcana, maxArcana: clsData.arcanaMax };
}

/** The keys a save fills in when it changes the class and leaves them out (classChangeFill). */
export type ClassBoundFill = Partial<Pick<CharacterData, "arcana" | "maxArcana" | "spells">>;

/**
 * What a save that changes the stored class from `storedClass` to `patch.class`
 * does not send of the keys the class decides, as the sheet sets them when the
 * class is picked: the new class's arcana and max arcana (computeStartingStats),
 * and no spells. Arcana and its max are written together: one the save sends
 * stays, the other comes from the new class, and the arcana is held at the max
 * (0 is no max). The spells only while the owner may write them
 * (`spellsWritable`: the abilities step is open, or the DM saves). Empty when
 * the save does not change the class or sends every one of these keys.
 */
export function classChangeFill(
  patch: Readonly<Record<string, unknown>>,
  storedClass: CharacterClass | null,
  spellsWritable: boolean,
): ClassBoundFill {
  if (!("class" in patch)) return {};
  const cls = typeof patch.class === "string" ? patch.class : null;
  if (cls === storedClass) return {};
  const fill: ClassBoundFill = {};
  const sentArcana = typeof patch.arcana === "number" ? patch.arcana : undefined;
  const sentMax = typeof patch.maxArcana === "number" ? patch.maxArcana : undefined;
  if (sentArcana === undefined || sentMax === undefined) {
    const start = classArcana(cls);
    const maxArcana = sentMax ?? start.maxArcana;
    const arcana = sentArcana ?? start.arcana;
    fill.maxArcana = maxArcana;
    fill.arcana = maxArcana > 0 ? Math.min(arcana, maxArcana) : arcana;
  }
  if (!("spells" in patch) && spellsWritable) fill.spells = [];
  return fill;
}

/**
 * A save that changes the class from `storedClass` and would store more
 * arcana than the new class allows while the max it stores is 0 (no max):
 * the arcana may then be at most the new class's own start, so a class
 * without arcana (max 0, start 0) gets none, also when the save sends arcana
 * (a Wizard at 20 saving the Fighter class with arcana 3). `patch` is the save
 * after classChangeFill, so it holds the max it stores. A max above 0 is
 * aboveMax's to check. Null when the arcana holds or the class stays.
 */
export function arcanaAboveClass(
  patch: Readonly<Record<string, unknown>>,
  storedClass: CharacterClass | null,
): Extract<AboveMax, { code: "valueAboveMax" }> | null {
  if (!("class" in patch)) return null;
  const cls = typeof patch.class === "string" ? patch.class : null;
  if (cls === storedClass || patch.maxArcana !== 0 || typeof patch.arcana !== "number") return null;
  const start = classArcana(cls).arcana;
  return patch.arcana > start ? { code: "valueAboveMax", field: "arcana", max: start, maxField: "maxArcana" } : null;
}

/**
 * The starting stats of a new race or class chosen on an existing sheet. The
 * potions merge per potion, so each one the character holds that the
 * new class does not start with is written as 0: the old class's own potion
 * (a class-only potion) is reset, as the race-class route does. No coins: the
 * server changes the gold by the difference in starting gold when the save
 * sends none (goldForNewChoice), and silver and copper stay.
 */
export function statsForNewChoice(
  race: Race | null,
  cls: CharacterClass | null,
  religion: string | null | undefined,
  held: Readonly<Record<string, number>>,
): Partial<CharacterData> {
  const { gold: _gold, silver: _silver, copper: _copper, ...stats } = computeStartingStats(race, cls, religion);
  return { ...stats, potions: resetPotions(held, stats.potions ?? {}) };
}

/** A race and class. */
export type Choice = { race: Race | null; class: CharacterClass | null };

/** The purse after a new race or class: the gold, and the starting gold still owed (CharacterData.startingGoldOwed). */
export type GoldForNewChoice = Pick<CharacterData, "gold" | "startingGoldOwed">;

/**
 * The gold after a new race or class: the stored gold plus the new choice's
 * starting gold less the old choice's (computeStartingStats, the race's part
 * included if it has one), less what an earlier change still owes. Gold
 * never goes below 0: what it could not pay is owed instead and paid by the
 * next change first. So changing back gives back what the change took, and
 * buying before a change never gains, also when the gold hit 0 on the way
 * (a Wizard with 1 gp going Fighter and back has 1 gp again). Held at most at
 * the rules' coin cap. Silver and copper are not touched. No class counts
 * as no starting gold. Null when the choice stays.
 */
export function goldForNewChoice(stored: Choice & GoldForNewChoice, next: Choice): GoldForNewChoice | null {
  // No class starts with nothing, both ways: a first class brings its start
  // and a class cleared takes it back, so clearing and picking again never gains.
  if (stored.class === next.class && stored.race === next.race) return null;
  const startOf = (c: Choice): number => computeStartingStats(c.race, c.class).gold ?? 0;
  const gold = stored.gold - stored.startingGoldOwed + startOf(next) - startOf(stored);
  return { gold: Math.max(0, Math.min(getRules().gold.max, gold)), startingGoldOwed: Math.max(0, -gold) };
}

/** The gear a race and class start with, worn. */
export type StartingGear = Pick<CharacterData, "equippedWeapons" | "equippedArmor" | "equippedShield">;

/**
 * The gear a character of `cls` (and `race`) starts with, each piece marked
 * as the character's own: taken off or swapped, it goes to the pack like
 * bought gear. Each is also marked as starting gear, in the pack too,
 * so a new race or class takes it back instead of packing it as bought
 * (gearForNewChoice). Nothing without a class (or one the game no longer has).
 */
export function computeStartingEquipment(
  cls: CharacterClass | null,
  race?: Race | null,
): StartingGear {
  const classData = cls ? CLASSES[cls] : undefined;
  if (!classData) return { equippedWeapons: [], equippedArmor: [], equippedShield: null };
  const se = classData.startingEquipment;

  // The class's weapon, and the race's too (the rulebook gives both
  // "starting equipment (weapons, food...)"; the race's was never handed out).
  // The same weapon twice is given once. The food die is in
  // computeStartingStats, since it takes the race's and the class's.
  const equippedWeapons: CharacterData["equippedWeapons"] = [];
  const raceWeapon = race ? RACES[race]?.startingEquipment?.weapon : undefined;
  for (const name of [se.weapon, raceWeapon]) {
    const weapon = name ? getWeapon(name) : undefined;
    if (!weapon || equippedWeapons.some((w) => w.name === weapon.name)) continue;
    equippedWeapons.push({
      name: weapon.name,
      damage: weapon.damage,
      bonus: weapon.bonus,
      range: weapon.range,
      break: weapon.break,
      owned: true,
      starting: true,
    });
  }

  const equippedArmor: CharacterData["equippedArmor"] = [];
  if (se.armor) {
    for (const [slot, armorName] of Object.entries(se.armor)) {
      const piece = ARMOR.find((a) => a.name === armorName && a.bodypart === slot);
      if (piece) {
        equippedArmor.push({
          name: piece.name,
          bodypart: slot,
          ac: piece.ac,
          hp: piece.hp,
          maxHp: piece.hp,
          disadvantage: piece.disadvantage,
          owned: true,
          starting: true,
        });
      }
    }
  }

  let equippedShield: CharacterData["equippedShield"] = null;
  if (se.shield) {
    const shield = SHIELDS.find((s) => s.name === se.shield);
    if (shield) {
      equippedShield = {
        name: shield.name,
        ac: shield.ac,
        hp: shield.hp,
        maxHp: shield.hp,
        damage: shield.damage,
        disadvantage: shield.disadvantage,
        owned: true,
        starting: true,
      };
    }
  }

  return { equippedWeapons, equippedArmor, equippedShield };
}
