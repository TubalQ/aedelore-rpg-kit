import type { TokenRef } from "../../auth/token-ref.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ApiClient } from "../../api/client.js";
import { safeTool } from "../safe-tool.js";
import { asRecord, text, textError, withCharacter } from "../helpers.js";
import * as charactersApi from "../../api/characters.js";
import { restChangeText } from "./rest.js";
import type { Relationship } from "../../types.js";
import { unframeName } from "../player-text.js";
import { gameDataIfLoaded, potionLabel } from "../../game-data/loader.js";
import type { PotionEntry } from "../../game-data/types.js";

/** The app's largest potion count (POTION_COUNT_MAX in src/lib/schemas/character.ts). */
const POTION_COUNT_MAX = 999;

/** A potion by its id or its English name, case aside; null when the game has none such. */
export function findPotion(potions: readonly PotionEntry[], wanted: string): PotionEntry | null {
  const w = unframeName(wanted).trim().toLowerCase();
  return potions.find((p) => p.id.toLowerCase() === w) ?? potions.find((p) => potionLabel(p).toLowerCase() === w || p.name.toLowerCase() === w) ?? null;
}

/**
 * The answer to a drink: how many are left, what the app applied (with the
 * roll), and for a potion it applies nothing to, its effect for the table.
 */
export function potionUseAnswer(result: Record<string, unknown>, potion: PotionEntry | null, id: string): string {
  const name = potion ? potionLabel(potion) : id;
  const left = potionCounts(asRecord(asRecord(result.character).data))[id] ?? 0;
  const changes = Array.isArray(result.changes) ? result.changes.map((c) => restChangeText(asRecord(c))) : [];
  const lines = [`Drank one ${name}: ${left} left.${changes.length ? ` ${changes.join(", ")}.` : ""}`];
  const applies = !!potion?.use && (potion.use.hpDice !== "" || potion.use.arcana > 0);
  if (changes.length > 0) lines.push("The app applied it; do not set HP or Arcana again.");
  else if (applies) lines.push("Nothing more to give: the value it raises is already at its max. Do not set HP or Arcana yourself.");
  if (!applies && potion?.effect) lines.push(`Effect: ${potion.effect} The app applies none of it: play it out at the table.`);
  return lines.join("\n");
}

function potionCounts(data: Record<string, unknown>): Record<string, number> {
  const raw = data.potions;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter((e): e is [string, number] => typeof e[1] === "number"));
}

// Mirrors the app's CharacterDataSchema bounds (ints, non-negative except worthiness),
// so a value the app would read back as 0 is rejected here instead of silently wiped.
const count = z.number().int().min(0);
const MAX_BACKGROUND = 10_000;

// HP and arcana are held at the sheet's own maximum, as the app's DM control
// endpoint holds HP (dmUpdateHp: 0 to maxHp), and the answer says so.
// A maximum of 0 is a sheet not filled in yet and holds nothing.
const VITAL_MAX: Readonly<Record<string, string>> = { hp: "maxHp", arcana: "maxArcana" };

/** The value to store: `asked`, or the sheet's maximum when it is above it. */
function heldAtMax(key: string, asked: number, data: Record<string, unknown>): number {
  const maxKey = VITAL_MAX[key];
  const max = maxKey ? Number(data[maxKey]) : Number.NaN;
  return Number.isFinite(max) && max > 0 && asked > max ? max : asked;
}

export function registerCharacterGameplayTools(server: McpServer, client: ApiClient, token: TokenRef): void {
  safeTool(
    server,
    "update_hp",
    "Set HP, arcana, willpower, worthiness, bleed or weakened for a character. HP and arcana stop at the sheet's maximum. A rest is not set here: the rest endpoint applies it. Log what caused the change in the session log.",
    {
      character_id: z.number().int().positive().describe("Character ID"),
      hp: count.max(999).optional().describe("Current HP"),
      arcana: count.max(99).optional().describe("Current arcana"),
      willpower: count.max(3).optional().describe("Willpower (0-3)"),
      worthiness: z.number().int().min(-10).max(10).optional().describe("Worthiness (-10 to 10)"),
      bleed: count.max(6).optional().describe("Bleed level (0-6)"),
      weakened: count.max(6).optional().describe("Weakened level (0-6)"),
    },
    async ({ character_id, ...values }) => {
      const changes = Object.entries(values).filter(([, v]) => v !== undefined) as Array<[string, number]>;
      if (changes.length === 0) return textError("No changes specified.");
      return withCharacter(client, token, character_id, (data) => {
        const applied = changes.map(([key, asked]) => {
          const value = heldAtMax(key, asked, data);
          data[key] = value;
          return value === asked ? `${key} ${value}` : `${key} ${value} (its maximum on the sheet; ${asked} was asked)`;
        });
        return text(
          `Updated: ${applied.join(", ")}.\nLog what caused it in the session log. If unsure about defense or healing rules, call get_rules.`,
        );
      });
    },
    { role: "player" },
  );

  safeTool(
    server,
    "update_inventory",
    "Set the coins (gold, silver, copper) and/or food for a character (whole, non-negative numbers). Each coin is counted on its own: 1 gp = 100 sp, 1 sp = 100 cp, and the sheet never changes one coin into another (only the DM's shop does). A purchase, a repair or a sale at the shop is not set here: the shop takes and pays the coins.",
    {
      character_id: z.number().int().positive().describe("Character ID"),
      gold: count.optional().describe("Gold (gp)"),
      silver: count.optional().describe("Silver (sp)"),
      copper: count.optional().describe("Copper (cp)"),
      food: count.optional().describe("Food amount"),
    },
    async ({ character_id, gold, silver, copper, food }) => {
      if (gold === undefined && silver === undefined && copper === undefined && food === undefined) return textError("No changes specified.");
      return withCharacter(client, token, character_id, (data) => {
        const changes: string[] = [];
        const coins = [["gold", "Gold", gold], ["silver", "Silver", silver], ["copper", "Copper", copper]] as const;
        for (const [key, label, value] of coins) {
          if (value === undefined) continue;
          data[key] = value;
          changes.push(`${label} ${value}`);
        }
        if (food !== undefined) {
          data.food = food;
          changes.push(`Food ${food}`);
        }
        return text(`Updated: ${changes.join(", ")}`);
      });
    },
    { role: "player" },
  );

  safeTool(
    server,
    "add_notes",
    "Append a note to the character's background/notes (shown on the character sheet, Lore tab).",
    {
      character_id: z.number().int().positive().describe("Character ID"),
      text: z.string().min(1).max(2000).describe("Text to append"),
    },
    async ({ character_id, text: note }) =>
      withCharacter(client, token, character_id, (data) => {
        const current = typeof data.background === "string" ? data.background.trim() : "";
        const next = current ? `${current}\n\n${note.trim()}` : note.trim();
        if (next.length > MAX_BACKGROUND) {
          return textError(
            `ERROR: Background/notes would be ${next.length} characters (max ${MAX_BACKGROUND}). Summarise older notes first. Nothing was saved.`,
          );
        }
        data.background = next;
        return text("Note added to the character's background/notes.");
      }),
    { role: "player" },
  );

  safeTool(
    server,
    "update_relationships",
    "Set the character's active NPC relationships. Replaces the active list; archived relationships are kept.",
    {
      character_id: z.number().int().positive().describe("Character ID"),
      relationships: z
        .array(
          z.object({
            name: z.string().min(1).describe("NPC name"),
            relation: z.string().optional().describe("Relation type (e.g. Ally, Rival, Mentor, Enemy)"),
            notes: z.string().optional().describe("Notes about this relationship"),
          }),
        )
        .describe("Active relationships"),
    },
    async ({ character_id, relationships }) =>
      withCharacter(client, token, character_id, (data) => {
        const existing = (data.relationships ?? []) as Relationship[];
        // The sheet shows each relationship framed as the player's words, and
        // a player's campaign view shows NPC names framed as the DM's. The AI
        // sends the whole list back, so a value copied with its frame means
        // the words inside it.
        const active = relationships.map((r) => ({
          name: unframeName(r.name).trim(),
          relation: unframeName(r.relation ?? ""),
          notes: unframeName(r.notes ?? ""),
          archived: false,
        }));
        const names = new Set(active.map((r) => r.name));
        const archived = existing.filter((r) => r.archived && !names.has(r.name));
        data.relationships = [...active, ...archived];
        return text(
          `Relationships updated (${relationships.length} active${archived.length ? `, ${archived.length} archived kept` : ""}).`,
        );
      }),
    { role: "player" },
  );

  safeTool(
    server,
    "use_potion",
    "Drink one potion through the app, as the sheet's Use button: the app takes one from the count and rolls and applies what the potion gives (HP, Arcana), up to the max. Refused with none left, at 0 HP or while transformed.",
    {
      character_id: z.number().int().positive().describe("Character ID"),
      potion: z.string().min(1).describe("The potion's id or English name (get_game_data type potions)"),
    },
    async ({ character_id, potion }) => {
      const potions = gameDataIfLoaded()?.potions ?? [];
      const found = findPotion(potions, potion);
      if (!found && potions.length > 0) {
        return textError(`No potion called that in this game system. The potions: ${potions.map((p) => `${potionLabel(p)} (id ${p.id})`).join(", ")}. Nothing changed.`);
      }
      const id = found?.id ?? potion.trim();
      const result = asRecord(await charactersApi.usePotion(client, token, character_id, id));
      return text(potionUseAnswer(result, found, id));
    },
    { role: "player" },
  );

  safeTool(
    server,
    "set_potions",
    "Set how many of each potion a character carries (new counts, not deltas), e.g. loot or a gift. In a campaign only its DM sets the counts (a player drinks with use_potion); outside one the owner does. The app refuses a count above a potion's cap, and a potion the class does not carry.",
    {
      character_id: z.number().int().positive().describe("Character ID"),
      potions: z.record(z.string().min(1), count.max(POTION_COUNT_MAX)).describe("Counts by potion id or English name, e.g. { \"healing-potion\": 2 }"),
    },
    async ({ character_id, potions: asked }) => {
      const potions = gameDataIfLoaded()?.potions ?? [];
      const entries = Object.entries(asked);
      if (entries.length === 0) return textError("No changes specified.");
      return withCharacter(client, token, character_id, (data) => {
        const counts = potionCounts(data);
        const next: Record<string, number> = {};
        const unknown: string[] = [];
        for (const [key, n] of entries) {
          const found = findPotion(potions, key);
          const id = found?.id ?? (Object.hasOwn(counts, key) ? key : null);
          if (id) next[id] = n;
          else unknown.push(key);
        }
        if (unknown.length) return textError(`No potion called ${unknown.join(", ")} in this game system. The potions: ${potions.map((p) => `${potionLabel(p)} (id ${p.id})`).join(", ") || "none"}. Nothing changed.`);
        data.potions = { ...counts, ...next };
        const shown = Object.entries(next).map(([id, n]) => {
          const p = potions.find((x) => x.id === id);
          return `${p ? potionLabel(p) : id} ${n}${p && p.max > 0 ? `/${p.max}` : ""}`;
        });
        return text(`Potions: ${shown.join(", ")}.`);
      });
    },
    { role: "player" },
  );
}
