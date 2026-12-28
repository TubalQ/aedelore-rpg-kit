import { z } from "zod";

// Mirrors the app's EQUIPMENT_TYPES / RARITIES (src/lib/schemas/character.ts).
// The MCP is built separately (its own package and image), so it cannot
// import the app schemas; keep these two lists in sync with the app.
// /api/contracts and the MCP's /health report any drift.
export const EQUIPMENT_TYPES = ["weapon", "armor", "shield", "misc"] as const;
export const RARITIES = ["common", "enchanted", "rare", "legendary"] as const;

export interface EquipmentBonus {
  stat: string;
  value: number;
}

/**
 * "+1 Intelligence" -> { stat: "Intelligence", value: 1 }. The app stores
 * bonuses as objects; an unparsable string is reported instead of dropped.
 */
export function parseBonusStrings(raw: readonly string[]): { bonuses: EquipmentBonus[]; invalid: string[] } {
  const bonuses: EquipmentBonus[] = [];
  const invalid: string[] = [];
  for (const entry of raw) {
    const match = entry.trim().match(/^([+-]?\d+)\s+(.+)$/);
    if (match) bonuses.push({ stat: match[2].trim(), value: Number(match[1]) });
    else invalid.push(entry);
  }
  return { bonuses, invalid };
}

/**
 * The app's DM equipment fields (StashEquipmentSchema in the app) that the
 * tools here write, in the app's order. The app serves its list at
 * /api/contracts as dmEquipmentFields, so a field added there and not here
 * shows as contract drift in /health.
 */
export const DM_EQUIPMENT_FIELDS = [
  "name",
  "type",
  "baseWeapon",
  "atkBonus",
  "ability",
  "damage",
  "range",
  "breakVal",
  "advantage",
  "baseArmor",
  "bodypart",
  "hp",
  "maxHp",
  "ac",
  "disadvantage",
  "description",
  "bonuses",
  "specialEffect",
  "rarity",
  "wearSlot",
] as const;

/** Looks up a base weapon's `ability` in the game data (undefined when unknown). */
export type BaseWeaponAbility = (weapon: string) => string | undefined;

export const abilityDescription =
  'For weapons: the attribute whose modifier is added to ATK on the player\'s sheet, a name from get_game_data attributes (or two joined with "/", the best of them counts, like a finesse weapon\'s ability). Left out with a base weapon: the base weapon\'s ability. "" or left out without a base weapon: none, ATK is the attack bonus alone.';

/**
 * The `ability` a DM weapon gets: the one given, else its base weapon's.
 * "" is an explicit none. Other equipment types have none.
 */
export function weaponAbility(
  type: string,
  ability: string | undefined,
  baseWeapon: string | undefined,
  baseAbility: BaseWeaponAbility,
): string | undefined {
  if (type !== "weapon") return undefined;
  if (ability !== undefined) return ability.trim() || undefined;
  return baseWeapon ? baseAbility(baseWeapon) || undefined : undefined;
}

export const bonusesInput = z
  .array(z.string())
  .max(10)
  .optional()
  .describe('Stat bonuses, each "+N StatName" with an attribute or skill name from get_game_data("attributes"), e.g. "+1 <attribute>"');

/** Tool parameters for DM equipment (give_equipment, add_box_equipment). */
export const equipmentToolShape = {
  name: z.string().min(1).max(200).describe("Equipment name"),
  type: z.enum(EQUIPMENT_TYPES).describe("Equipment type"),
  rarity: z.enum(RARITIES).optional().describe("Rarity tier (default common)"),
  description: z.string().max(5000).optional().describe("Description/lore"),
  special_effect: z.string().max(500).optional().describe("Special effect text"),
  bonuses: bonusesInput,
  base_weapon: z.string().optional().describe("Base weapon type (for weapons)"),
  atk_bonus: z.string().optional().describe("Attack bonus (for weapons)"),
  ability: z.string().max(200).optional().describe(abilityDescription),
  damage: z.string().optional().describe('Damage dice (for weapons, e.g. "1d8")'),
  range: z.string().optional().describe("Range (for weapons)"),
  break_val: z.string().optional().describe("Break value (for weapons)"),
  advantage: z.string().optional().describe("Advantage condition (for weapons)"),
  base_armor: z.string().optional().describe("Base armor type (for armor)"),
  bodypart: z.string().optional().describe("Body part, e.g. head, chest, feet (for armor)"),
  hp: z.number().int().min(0).optional().describe("HP value (for armor/shield)"),
  ac: z.number().int().min(0).optional().describe("AC value (for armor/shield)"),
  disadvantage: z.string().optional().describe("Disadvantage condition (for armor)"),
  wear_slot: z
    .string()
    .max(50)
    .optional()
    .describe("For misc equipment: the sort it is worn as. Names and how many of each can be worn are in get_game_data (armor.wearSlots). Its bonuses count only while the player wears it."),
};

type EquipmentToolArgs = z.infer<z.ZodObject<typeof equipmentToolShape>>;

/** The app's DmEquipment object from tool args, or the bonus strings that failed to parse. */
export function buildEquipment(
  args: EquipmentToolArgs,
  baseAbility: BaseWeaponAbility,
): { ok: true; equipment: Record<string, unknown> } | { ok: false; invalidBonuses: string[] } {
  const { bonuses, invalid } = parseBonusStrings(args.bonuses ?? []);
  if (invalid.length > 0) return { ok: false, invalidBonuses: invalid };

  const optional: Record<string, unknown> = {
    rarity: args.rarity,
    description: args.description,
    specialEffect: args.special_effect,
    bonuses: bonuses.length ? bonuses : undefined,
    baseWeapon: args.base_weapon,
    atkBonus: args.atk_bonus,
    ability: weaponAbility(args.type, args.ability, args.base_weapon, baseAbility),
    damage: args.damage,
    range: args.range,
    breakVal: args.break_val,
    advantage: args.advantage,
    baseArmor: args.base_armor,
    bodypart: args.bodypart,
    wearSlot: args.type === "misc" ? args.wear_slot : undefined,
    hp: args.hp,
    maxHp: args.hp,
    ac: args.ac,
    disadvantage: args.disadvantage,
  };
  const equipment: Record<string, unknown> = { name: args.name, type: args.type };
  for (const [k, v] of Object.entries(optional)) if (v !== undefined && v !== "") equipment[k] = v;
  return { ok: true, equipment };
}

export const invalidBonusMessage = (invalid: string[]): string =>
  `ERROR: Could not read bonus(es) ${invalid.map((b) => `"${b}"`).join(", ")}. Use "+N StatName" with an attribute or skill name from get_game_data("attributes"), e.g. "+1 <attribute>".`;
