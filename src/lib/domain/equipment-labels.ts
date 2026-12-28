import { EQUIPMENT_TYPES, RARITIES, type EquipmentType, type Rarity } from "@/lib/schemas/character";
import type { TranslationKey } from "@/lib/i18n";

export { EQUIPMENT_TYPES, RARITIES, type EquipmentType, type Rarity } from "@/lib/schemas/character";

export const RARITY_LABEL_KEYS: Record<Rarity, TranslationKey> = {
  common: "sessionCard.equipment.rarityCommon",
  enchanted: "sessionCard.equipment.rarityEnchanted",
  rare: "sessionCard.equipment.rarityRare",
  legendary: "sessionCard.equipment.rarityLegendary",
};

export const EQUIPMENT_TYPE_LABEL_KEYS: Record<EquipmentType, TranslationKey> = {
  weapon: "sessionCard.equipment.typeWeapon",
  armor: "sessionCard.equipment.typeArmor",
  shield: "sessionCard.equipment.typeShield",
  misc: "sessionCard.equipment.typeMisc",
};

const isEquipmentType = (value: string): value is EquipmentType => (EQUIPMENT_TYPES as readonly string[]).includes(value);
const isRarity = (value: string): value is Rarity => (RARITIES as readonly string[]).includes(value);

/**
 * A stored type or rarity in the reader's language, for views that get them
 * as plain strings (the player's session card and summary showed "weapon" and
 * "legendary"). A value outside the lists, such as older free text, is shown
 * as it was typed.
 */
export function equipmentTypeLabel(type: string, t: (key: TranslationKey) => string): string {
  const key = type.trim().toLowerCase();
  return isEquipmentType(key) ? t(EQUIPMENT_TYPE_LABEL_KEYS[key]) : type;
}

export function rarityLabel(rarity: string, t: (key: TranslationKey) => string): string {
  const key = rarity.trim().toLowerCase();
  return isRarity(key) ? t(RARITY_LABEL_KEYS[key]) : rarity;
}
