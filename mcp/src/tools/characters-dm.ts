import type { TokenRef } from "../auth/token-ref.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ApiClient } from "../api/client.js";
import * as campaignsApi from "../api/campaigns.js";
import * as charactersApi from "../api/characters.js";
import { baseWeaponAbility, getGameData } from "../game-data/loader.js";
import { releaseVoidCorruption, setVoidCorruption } from "./characters/void-corruption.js";
import { safeTool } from "./safe-tool.js";
import { buildEquipment, equipmentToolShape, invalidBonusMessage } from "./equipment-input.js";
import { text, textError, asRecord, asArray } from "./helpers.js";
import { renderCharacterSheet } from "./characters/sheet.js";
import { PLAYER_FIELD, playerValue } from "./player-text.js";

export function registerDmCharacterTools(
  server: McpServer,
  client: ApiClient,
  token: TokenRef,
): void {
  safeTool(
    server,
    "list_campaign_characters",
    "List all player characters in a campaign with XP and lock status",
    { campaign_id: z.number().int().positive().describe("Campaign ID") },
    async ({ campaign_id }) => {
      const chars = asArray(await campaignsApi.listCampaignCharacters(
        client,
        token,
        campaign_id as number,
      ));

      if (!chars.length) return text("No characters in this campaign.");

      let output = `# Campaign Characters (${chars.length})\n\n`;
      for (const c of chars) {
        const d = asRecord(c.data ?? {});
        output += `**${playerValue(PLAYER_FIELD.characterName, c.name, "Unnamed")}** (ID: ${c.id})`;
        if (d.race) output += ` -- ${playerValue(PLAYER_FIELD.race, d.race)} ${playerValue(PLAYER_FIELD.class, d.class)}`;
        if (d.religion) output += ` (${playerValue(PLAYER_FIELD.religion, d.religion)})`;
        output += `\n  XP: ${c.xp || 0}`;
        output += ` | Locks: race/class=${c.raceClassLocked ? "LOCKED" : "open"}, attributes=${c.attributesLocked ? "LOCKED" : "open"}, abilities=${c.abilitiesLocked ? "LOCKED" : "open"}`;
        output += "\n\n";
      }
      return text(output.trim());
    },
    { role: "dm" },
  );

  safeTool(
    server,
    "get_character_build",
    "Get a character's full sheet (stats, equipment, abilities, relationships, quest items, DM equipment, own pack).",
    { character_id: z.number().int().positive().describe("Character ID") },
    async ({ character_id }) => {
      const char = asRecord(await charactersApi.getCharacter(
        client,
        token,
        character_id as number,
      ));
      return text(renderCharacterSheet(char));
    },
    { role: "dm" },
  );

  safeTool(
    server,
    "give_xp",
    "Award XP to a character",
    {
      campaign_id: z.number().int().positive().describe("Campaign ID"),
      character_id: z.number().int().positive().describe("Character ID"),
      amount: z.number().int().min(1).max(10000).describe("XP amount (1-10000)"),
    },
    async ({ campaign_id, character_id, amount }) => {
      const result = asRecord(await campaignsApi.characterControl(
        client,
        token,
        campaign_id as number,
        { action: "giveXp", characterId: character_id, amount },
      ));
      return text(
        (result.message as string) || `Gave ${amount} XP to character ${character_id}.`,
      );
    },
    { role: "dm" },
  );

  safeTool(
    server,
    "give_item",
    "Give a quest item to a character",
    {
      campaign_id: z.number().int().positive().describe("Campaign ID"),
      character_id: z.number().int().positive().describe("Character ID"),
      name: z.string().describe("Item name"),
      description: z.string().optional().describe("Item description"),
    },
    async ({ campaign_id, character_id, name, description }) => {
      // DmGiveItemSchema (QuestItemSchema) kräver description (icke-valfri) → default till "".
      const item: Record<string, unknown> = { name, description: description ?? "" };
      const result = asRecord(await campaignsApi.characterControl(
        client,
        token,
        campaign_id as number,
        { action: "giveItem", characterId: character_id, item },
      ));
      return text(
        (result.message as string) || `Gave item "${name}" to character ${character_id}.`,
      );
    },
    { role: "dm" },
  );

  safeTool(
    server,
    "remove_item",
    "Remove a quest item from a character",
    {
      campaign_id: z.number().int().positive().describe("Campaign ID"),
      character_id: z.number().int().positive().describe("Character ID"),
      name: z.string().describe("Item name to remove"),
    },
    async ({ campaign_id, character_id, name }) => {
      const result = asRecord(await campaignsApi.characterControl(
        client,
        token,
        campaign_id as number,
        { action: "removeItem", characterId: character_id, itemName: name },
      ));
      return text(
        (result.message as string) ||
          `Removed item "${name}" from character ${character_id}.`,
      );
    },
    { role: "dm" },
  );

  safeTool(
    server,
    "give_equipment",
    "Give DM special equipment (weapon, armor, shield or misc) straight to a character. Supports rarity, stat bonuses and special effects. To prepare items for later hand-out, use add_box_equipment.",
    {
      campaign_id: z.number().int().positive().describe("Campaign ID"),
      character_id: z.number().int().positive().describe("Character ID"),
      ...equipmentToolShape,
    },
    async ({ campaign_id, character_id, ...args }) => {
      const built = buildEquipment(args, baseWeaponAbility);
      if (!built.ok) return textError(invalidBonusMessage(built.invalidBonuses));
      const result = asRecord(
        await campaignsApi.characterControl(client, token, campaign_id, {
          action: "giveEquipment",
          characterId: character_id,
          equipment: built.equipment,
        }),
      );
      return text(
        (result.message as string) ||
          `Gave ${args.rarity || "common"} ${args.type} "${args.name}" to character ${character_id}.`,
      );
    },
    { role: "dm" },
  );

  safeTool(
    server,
    "remove_equipment",
    "Remove DM Special Equipment from a character by name",
    {
      campaign_id: z.number().int().positive().describe("Campaign ID"),
      character_id: z.number().int().positive().describe("Character ID"),
      name: z.string().describe("Equipment name to remove"),
    },
    async ({ campaign_id, character_id, name }) => {
      const result = asRecord(await campaignsApi.characterControl(
        client,
        token,
        campaign_id as number,
        { action: "removeEquipment", characterId: character_id, equipmentName: name },
      ));
      return text(
        (result.message as string) ||
          `Removed equipment "${name}" from character ${character_id}.`,
      );
    },
    { role: "dm" },
  );

  safeTool(
    server,
    "set_character_locks",
    "Lock or unlock character sheet sections",
    {
      campaign_id: z.number().int().positive().describe("Campaign ID"),
      character_id: z.number().int().positive().describe("Character ID"),
      race_class_locked: z.boolean().optional().describe("Lock race/class section"),
      attributes_locked: z.boolean().optional().describe("Lock attributes section"),
      abilities_locked: z.boolean().optional().describe("Lock abilities section"),
    },
    async ({
      campaign_id,
      character_id,
      race_class_locked,
      attributes_locked,
      abilities_locked,
    }) => {
      const locks: Record<string, unknown> = {};
      if (race_class_locked !== undefined) locks.raceClassLocked = race_class_locked;
      if (attributes_locked !== undefined) locks.attributesLocked = attributes_locked;
      if (abilities_locked !== undefined) locks.abilitiesLocked = abilities_locked;

      const result = asRecord(await campaignsApi.characterControl(
        client,
        token,
        campaign_id as number,
        { action: "setLocks", characterId: character_id, ...locks },
      ));

      const changes: string[] = [];
      if (race_class_locked !== undefined)
        changes.push(`race/class=${race_class_locked ? "LOCKED" : "unlocked"}`);
      if (attributes_locked !== undefined)
        changes.push(`attributes=${attributes_locked ? "LOCKED" : "unlocked"}`);
      if (abilities_locked !== undefined)
        changes.push(`abilities=${abilities_locked ? "LOCKED" : "unlocked"}`);

      return text(
        (result.message as string) ||
          `Character ${character_id} locks updated: ${changes.join(", ") || "(no changes)"}`,
      );
    },
    { role: "dm" },
  );

  safeTool(
    server,
    "set_void_corruption",
    "Set a character's Void corruption step: 0 is no stage, each step is one stage (void_corruption in get_game_data), and from the stage where the DM takes over you play the character and the step can no longer be lowered step by step (release_void_corruption sets it to 0). Only the campaign's DM.",
    {
      character_id: z.number().int().positive().describe("Character ID"),
      level: z.number().int().min(0).describe("The new step, 0 up to the number of stages"),
    },
    async ({ character_id, level }) =>
      setVoidCorruption(client, token, character_id, level, getGameData().voidCorruption?.stages ?? []),
    { role: "dm" },
  );

  safeTool(
    server,
    "release_void_corruption",
    "Release a character from Void corruption: the step goes back to 0 from any stage, also the one where the DM takes over, and the stage bonuses stop counting. Only the campaign's DM, and only when the story frees the character.",
    {
      character_id: z.number().int().positive().describe("Character ID"),
    },
    async ({ character_id }) => releaseVoidCorruption(client, token, character_id, getGameData().voidCorruption?.stages ?? []),
    { role: "dm" },
  );
}
