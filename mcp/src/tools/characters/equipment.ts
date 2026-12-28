import type { TokenRef } from "../../auth/token-ref.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ApiClient } from "../../api/client.js";
import { getGameData } from "../../game-data/loader.js";
import { safeTool } from "../safe-tool.js";
import { text, textError, withCharacter } from "../helpers.js";
import { bodyParts, isMisc, resolveWearSlot, weaponStats, withoutDmCopySuffix, wornPieces, wornSummary } from "./sheet.js";
import type { DmEquipment, EquippedArmor, EquippedShield, EquippedWeapon, WornItem } from "../../types.js";
import type { WearSlot } from "../../game-data/types.js";
import { unframeName } from "../player-text.js";

const MAX_WEAPON_SLOTS = 3;
const SHIELD = "shield";

function bodyPartError(part: string): string {
  return `ERROR: Unknown body part "${part}". Valid: ${bodyParts().join(", ")}.`;
}

/**
 * Each armor piece belongs to one body part. Putting the same piece on
 * every part stacked AC far past the system's maximum (AC 28, max 18). The
 * part defaults to the armor's own and must match it.
 */
export function armorBodyPart(
  armor: { name: string; bodypart?: string },
  requested: string | undefined,
  known: string[],
): { part: string } | { error: string; part: string } {
  const own = typeof armor.bodypart === "string" && armor.bodypart ? armor.bodypart.toLowerCase() : undefined;
  const part = requested?.toLowerCase() ?? own;
  if (!part) return { error: `"${armor.name}" has no body part in the game data; pass body_part.`, part: "" };
  if (!known.includes(part)) return { error: "unknown part", part };
  if (own && part !== own) return { error: `"${armor.name}" is worn on ${own}, not ${part}.`, part };
  return { part };
}

/**
 * The answer of equip_weapon: "Equipped Dagger in slot 1 (ATK:+1 DMG:1d6)".
 * The brackets are left out when the weapon has no values filled in.
 */
export function equippedWeaponMessage(
  name: string,
  asked: number,
  placed: number,
  weapon: Partial<Pick<EquippedWeapon, "bonus" | "damage" | "range" | "break">>,
): string {
  const moved = placed !== asked ? ` (slot ${asked} was past the last weapon)` : "";
  const stats = weaponStats(weapon);
  return `Equipped ${name} in slot ${placed}${moved}${stats ? ` (${stats})` : ""}`;
}

export const WEAR_ACTIONS = ["wear", "take_off"] as const;
export type WearAction = (typeof WEAR_ACTIONS)[number];

/**
 * Puts misc DM equipment on or takes it off: the new worn list and what to
 * say, or why not. The same rule as the sheet's wear button (one piece per
 * reference, a sort holds up to its limit); the app checks it again when the
 * list is saved (checkWornItems in src/lib/domain/wear-slots.ts), so this is
 * for a clear answer, never the only check.
 */
export function wearItem(
  data: Record<string, unknown>,
  action: WearAction,
  itemName: string,
  wearSlots: readonly WearSlot[],
): { worn: WornItem[]; message: string } | { error: string } {
  const dmEquip = (Array.isArray(data.dmEquipment) ? data.dmEquipment : []) as DmEquipment[];
  const worn = (Array.isArray(data.wornItems) ? data.wornItems : []) as WornItem[];
  // The sheet shows a player DM equipment names framed: a name copied with
  // its frame means the name inside it.
  const wanted = unframeName(itemName).trim();
  const name = dmEquip.some((e) => e.name === wanted) ? wanted : withoutDmCopySuffix(wanted);
  const now = (list: readonly WornItem[]): string => `Worn now: ${wornSummary(dmEquip, list, wearSlots) || "(no sorts in the game data)"}.`;

  const named = dmEquip.flatMap((e, i) => (e.name === name ? [{ e, i }] : []));
  if (named.length === 0) {
    const misc = dmEquip.filter(isMisc).map((e) => e.name);
    return { error: `The character holds no DM equipment named "${wanted}". Misc DM equipment it holds: ${misc.join(", ") || "(none)"}.` };
  }
  const misc = named.filter(({ e }) => isMisc(e));
  if (misc.length === 0) {
    const sorts = wearSlots.map((s) => s.name).join(", ") || "none in the game data";
    return { error: `"${name}" is a ${String(named[0].e.type)}: only misc DM equipment is worn (sorts: ${sorts}). Weapons, armor and shields from the DM are equipped on the sheet.` };
  }

  const at = wornPieces(dmEquip, worn);
  const isOn = new Set(at.filter((i) => i >= 0));
  if (action === "take_off") {
    const k = at.findIndex((i) => misc.some((m) => m.i === i));
    if (k < 0) return { error: `${name} is not worn. ${now(worn)}` };
    const next = worn.filter((_, j) => j !== k);
    return { worn: next, message: `Took off ${name}. ${now(next)}` };
  }

  const piece = misc.find(({ i }) => !isOn.has(i));
  if (!piece) return { error: `${name} is already worn. ${now(worn)}` };
  const slot = resolveWearSlot(wearSlots, piece.e.wearSlot);
  if (!slot) return { error: "The game data has no sorts to wear misc equipment in (armor wearSlots)." };
  const inSlot = [...isOn].filter((i) => resolveWearSlot(wearSlots, dmEquip[i].wearSlot)?.name === slot.name).length;
  if (inSlot >= slot.limit) {
    return { error: `The ${slot.name} limit is reached (${inSlot}/${slot.limit}): take one off first. ${now(worn)}` };
  }
  const ref: WornItem = piece.e.stashId != null ? { name: piece.e.name, stashId: piece.e.stashId } : { name: piece.e.name };
  const next = [...worn, ref];
  return { worn: next, message: `Now wearing ${name} (${slot.name}); its bonuses count while it is worn. ${now(next)}` };
}

export function registerCharacterEquipmentTools(server: McpServer, client: ApiClient, token: TokenRef): void {
  safeTool(
    server,
    "wear_item",
    "Put on or take off misc DM equipment (the sorts and how many of each are armor wearSlots in get_game_data). A sort holds up to its limit, as on the sheet. Its bonuses count while it is worn. Weapons, armor and shields are not worn this way.",
    {
      character_id: z.number().int().positive().describe("Character ID"),
      action: z.enum(WEAR_ACTIONS),
      item_name: z.string().min(1).describe("Exact name of the DM equipment, as get_character shows it"),
    },
    async ({ character_id, action, item_name }) =>
      withCharacter(client, token, character_id, (data) => {
        const out = wearItem(data, action, item_name, getGameData().armor.wearSlots ?? []);
        if ("error" in out) return textError(`ERROR: ${out.error}`);
        data.wornItems = out.worn;
        return text(out.message);
      }),
    { role: "player" },
  );

  safeTool(
    server,
    "equip_weapon",
    "Equip a weapon in a slot (1-3): replaces the weapon there, or is added after the last weapon (weapons have no empty slots). Fills attack, damage, range and break from game data.",
    {
      character_id: z.number().int().positive().describe("Character ID"),
      slot: z.number().int().min(1).max(MAX_WEAPON_SLOTS).describe("Weapon slot (1-3)"),
      weapon_name: z.string().min(1).describe("Weapon name (see get_game_data('weapons'))"),
    },
    async ({ character_id, slot, weapon_name }) => {
      const info = getGameData().weapons.weapons.find((w) => w.name === weapon_name);
      if (!info) return textError(`ERROR: Unknown weapon "${weapon_name}". See get_game_data("weapons").`);

      return withCharacter(client, token, character_id, (data) => {
        const weapons = [...((data.equippedWeapons ?? []) as EquippedWeapon[])];
        const entry: EquippedWeapon = {
          name: info.name,
          damage: info.damage || "",
          bonus: info.bonus || "",
          range: info.range || "",
          break: info.break ?? 0,
        };
        // The sheet keeps weapons as a list without empty slots, so a slot past
        // the end is the next free one; the answer says which (slot 3 with one
        // weapon used to report nothing and land in slot 2).
        const at = Math.min(slot - 1, weapons.length);
        weapons[at] = entry;
        data.equippedWeapons = weapons;
        return text(equippedWeaponMessage(info.name, slot, at + 1, entry));
      });
    },
    { role: "player" },
  );

  safeTool(
    server,
    "equip_armor",
    "Equip an armor piece on a body part and/or a shield. Fills HP, AC and disadvantage from game data. Body parts come from get_game_data('armor') (bodyParts).",
    {
      character_id: z.number().int().positive().describe("Character ID"),
      body_part: z.string().optional().describe("Body part for the armor (defaults to the armor's own body part; must match it)"),
      armor_name: z.string().optional().describe("Armor name (see get_game_data('armor'))"),
      shield_name: z.string().optional().describe("Shield name (see get_game_data('shields'))"),
    },
    async ({ character_id, body_part, armor_name, shield_name }) => {
      const gd = getGameData();
      if (!armor_name && !shield_name) {
        return textError("ERROR: Provide armor_name (and optionally body_part), and/or shield_name.");
      }
      const armorInfo = armor_name ? gd.armor.armor.find((a) => a.name === armor_name) : undefined;
      if (armor_name && !armorInfo) return textError(`ERROR: Unknown armor "${armor_name}". See get_game_data("armor").`);
      const placed = armorInfo ? armorBodyPart(armorInfo, body_part, bodyParts()) : null;
      if (placed && "error" in placed) {
        return textError(placed.error === "unknown part" ? bodyPartError(placed.part) : `ERROR: ${placed.error}`);
      }
      const part = placed?.part;
      const shieldInfo = shield_name ? gd.shields.find((s) => s.name === shield_name) : undefined;
      if (shield_name && !shieldInfo) return textError(`ERROR: Unknown shield "${shield_name}". See get_game_data("shields").`);

      return withCharacter(client, token, character_id, (data) => {
        const done: string[] = [];
        if (armorInfo && part) {
          const armor = ((data.equippedArmor ?? []) as EquippedArmor[]).filter((a) => a.bodypart !== part);
          armor.push({
            name: armorInfo.name,
            bodypart: part,
            ac: armorInfo.ac ?? 0,
            hp: armorInfo.hp ?? 0,
            maxHp: armorInfo.hp ?? 0,
            disadvantage: armorInfo.disadvantage ?? null,
          });
          data.equippedArmor = armor;
          done.push(`Equipped ${armorInfo.name} on ${part} (HP:${armorInfo.hp} AC:${armorInfo.ac})`);
        }
        if (shieldInfo) {
          const shield: EquippedShield = {
            name: shieldInfo.name,
            ac: shieldInfo.ac ?? 0,
            hp: shieldInfo.hp ?? 0,
            maxHp: shieldInfo.hp ?? 0,
            damage: shieldInfo.damage || "",
            disadvantage: shieldInfo.disadvantage ?? null,
          };
          data.equippedShield = shield;
          done.push(`Equipped ${shieldInfo.name} (HP:${shieldInfo.hp} AC:${shieldInfo.ac})`);
        }
        return text(done.join("\n"));
      });
    },
    { role: "player" },
  );

  safeTool(
    server,
    "update_equipment_hp",
    `Set the current HP of an equipped armor piece or the shield (track damage in combat). Use a body part from get_game_data('armor') or "${SHIELD}".`,
    {
      character_id: z.number().int().positive().describe("Character ID"),
      piece: z.string().min(1).describe(`Body part (e.g. head, chest, feet) or "${SHIELD}"`),
      hp: z.number().int().min(0).describe("New current HP"),
    },
    async ({ character_id, piece, hp }) => {
      const part = piece.toLowerCase();
      if (part !== SHIELD && !bodyParts().includes(part)) return textError(bodyPartError(part));

      return withCharacter(client, token, character_id, (data) => {
        if (part === SHIELD) {
          const shield = data.equippedShield as EquippedShield | null | undefined;
          if (!shield) return textError("ERROR: No shield equipped.");
          if (shield.maxHp > 0 && hp > shield.maxHp) {
            return textError(`ERROR: HP ${hp} exceeds the shield's max HP ${shield.maxHp}.`);
          }
          data.equippedShield = { ...shield, hp };
          return text(`Shield HP ${hp}/${shield.maxHp}${hp === 0 ? " (BROKEN)" : ""}. Log the cause in the session log.`);
        }
        const armor = (data.equippedArmor ?? []) as EquippedArmor[];
        const piece = armor.find((a) => a.bodypart === part);
        if (!piece) return textError(`ERROR: No armor equipped on ${part}.`);
        if (piece.maxHp > 0 && hp > piece.maxHp) {
          return textError(`ERROR: HP ${hp} exceeds max HP ${piece.maxHp} for ${part}.`);
        }
        data.equippedArmor = armor.map((a) => (a.bodypart === part ? { ...a, hp } : a));
        return text(`${piece.name} (${part}) HP ${hp}/${piece.maxHp}${hp === 0 ? " (BROKEN)" : ""}. Log the cause in the session log.`);
      });
    },
    { role: "player" },
  );
}
