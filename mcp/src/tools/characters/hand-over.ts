import type { TokenRef } from "../../auth/token-ref.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ApiClient } from "../../api/client.js";
import * as charactersApi from "../../api/characters.js";
import * as campaignsApi from "../../api/campaigns.js";
import { safeTool } from "../safe-tool.js";
import { asArray, asRecord, text, textError } from "../helpers.js";
import { DM_FIELD, PLAYER_FIELD, dmValue, playerTextInline, playerValue, unframeName } from "../player-text.js";

// A player hands something to another character in the same campaign, as the
// sheet's Give button does: a pack row by its row_id (the whole stack or a
// count of it), or a quest item or DM equipment by its stash_id. Always a
// move; the app checks the campaign, what the giver holds, free picks and
// starting gear, and refuses with a coded error the answer explains.

const PACK_ROW_ID = /^[0-9a-f]{12}$/;

export interface Companion {
  id: number;
  name: string;
}

/** The other characters in the campaign, from its players list. */
export function companionsOf(players: Record<string, unknown>[], giverId: number): Companion[] {
  return players.flatMap((p): Companion[] => {
    const c = p.character;
    if (!c || typeof c !== "object") return [];
    const { id, name } = c as Record<string, unknown>;
    return typeof id === "number" && id !== giverId ? [{ id, name: typeof name === "string" ? name : "" }] : [];
  });
}

/** A recipient by id (a number, or digits) or by name, case and a frame aside; a string answer when none matches. */
export function findCompanion(companions: Companion[], to: string | number): Companion | string {
  const asId = typeof to === "number" ? to : /^\d+$/.test(to.trim()) ? Number(to.trim()) : null;
  if (asId !== null) return companions.find((c) => c.id === asId) ?? { id: asId, name: "" };
  const wanted = unframeName(String(to)).trim().toLowerCase();
  const found = companions.filter((c) => c.name.trim().toLowerCase() === wanted);
  if (found.length === 1) return found[0];
  const names = companions.map((c) => `${playerValue(PLAYER_FIELD.characterName, c.name, "Unnamed")} (id ${c.id})`).join(", ");
  if (found.length > 1) return `More than one character is called that; pass the id instead: ${names}.`;
  return companions.length ? `No other character in the campaign is called that. They are: ${names}.` : "There is no other character in the campaign to give to.";
}

type HeldKind = "quest" | "equipment";

/** A quest item (active or archived) or DM equipment the giver holds, by stash_id or else by name. */
export function findHeld(data: Record<string, unknown>, kind: HeldKind, stashId: number | undefined, name: string | undefined): { name: string; stashId?: number } | null {
  const lists = kind === "quest" ? [data.questItems, data.questItemsArchived] : [data.dmEquipment];
  const rows = lists.flatMap((l) => (Array.isArray(l) ? l : [])).filter((r): r is Record<string, unknown> => !!r && typeof r === "object");
  const wanted = name === undefined ? undefined : unframeName(name).trim();
  const hit =
    stashId !== undefined ? rows.find((r) => r.stashId === stashId) : rows.find((r) => typeof r.name === "string" && r.name.trim() === wanted);
  if (!hit || typeof hit.name !== "string") return null;
  return typeof hit.stashId === "number" ? { name: hit.name, stashId: hit.stashId } : { name: hit.name };
}

export function registerCharacterHandOverTools(server: McpServer, client: ApiClient, token: TokenRef): void {
  safeTool(
    server,
    "give_to_character",
    "Hand something the character holds to another character in the same campaign: a pack row by row_id (the whole stack, or count of it), or a quest item or DM equipment by stash_id (from the sheet). The recipient by name or character id.",
    {
      character_id: z.number().int().positive().describe("The giver's character ID"),
      to: z.union([z.string().min(1), z.number().int().positive()]).describe("The recipient: character name or id"),
      kind: z.enum(["inventory", "quest", "equipment"]).describe("inventory (own pack), quest (quest item) or equipment (DM equipment)"),
      row_id: z.string().regex(PACK_ROW_ID, "a pack row's row_id: 12 hex digits from the sheet").optional().describe("inventory: the row's row_id from the sheet"),
      count: z.number().int().min(1).optional().describe("inventory: how many of the stack (default the whole stack)"),
      stash_id: z.number().int().positive().optional().describe("quest / equipment: its stash_id from the sheet"),
      name: z.string().min(1).optional().describe("quest / equipment without a stash_id: its exact name"),
    },
    async ({ character_id, to, kind, row_id, count, stash_id, name }) => {
      const giver = asRecord(await charactersApi.getCharacter(client, token, character_id));
      const campaignId = giver.campaignId;
      if (typeof campaignId !== "number") return textError("The character is in no campaign: handing over is between characters of one campaign. Nothing was given.");

      let item: Record<string, unknown>;
      let what: string;
      if (kind === "inventory") {
        if (!row_id) return textError("Pass row_id: the pack row's row_id from the sheet (get_character). Nothing was given.");
        item = { kind, rowId: row_id, ...(count !== undefined ? { count } : {}) };
        const row = (Array.isArray(asRecord(giver.data ?? {}).inventory) ? (asRecord(giver.data ?? {}).inventory as unknown[]) : []).find(
          (r) => !!r && typeof r === "object" && (r as Record<string, unknown>).id === row_id,
        ) as Record<string, unknown> | undefined;
        what = row && typeof row.name === "string" ? playerTextInline("inventory.name", row.name) : `row ${row_id}`;
      } else {
        if (stash_id === undefined && name === undefined) return textError("Pass stash_id (from the sheet) or the exact name. Nothing was given.");
        const held = findHeld(asRecord(giver.data ?? {}), kind, stash_id, name);
        if (!held) return textError(`The character holds no such ${kind === "quest" ? "quest item" : "DM equipment"}. Read the sheet (get_character) for its stash_id. Nothing was given.`);
        item = { kind, ...held };
        what = dmValue(kind === "quest" ? DM_FIELD.questItemName : DM_FIELD.dmEquipmentName, held.name);
      }

      const players = asArray(await campaignsApi.listPlayers(client, token, campaignId));
      const target = findCompanion(companionsOf(players, character_id), to);
      if (typeof target === "string") return textError(`${target} Nothing was given.`);

      await charactersApi.playerGive(client, token, character_id, { toCharacterId: target.id, item });
      const who = target.name ? playerValue(PLAYER_FIELD.characterName, target.name) : `character ${target.id}`;
      return text(`Given: ${count !== undefined ? `${count} x ` : ""}${what} to ${who}. It is on their sheet now and no longer on the giver's.`);
    },
    { role: "player" },
  );
}
