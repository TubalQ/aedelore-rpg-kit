import type { TokenRef } from "../../auth/token-ref.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ApiClient } from "../../api/client.js";
import * as charactersApi from "../../api/characters.js";
import * as campaignsApi from "../../api/campaigns.js";
import { REST_KINDS } from "../../game-data/contracts.js";
import { gameDataIfLoaded } from "../../game-data/loader.js";
import { safeTool } from "../safe-tool.js";
import { asRecord, text } from "../helpers.js";

// Rests go through the app's rest endpoint, which rolls the HP and applies
// what the rules give back (HP, arcana, weakened, willpower, transform
// charges), under a row lock: the same rest the sheet's button takes. In a
// campaign whose rules say so, a long rest waits for the DM, who releases one
// long rest for every character of the campaign at once.

const FIELD_NAMES: Readonly<Record<string, string>> = {
  hp: "HP",
  arcana: "Arcana",
  weakened: "Weakened",
  willpower: "Willpower",
  charges: "Transform charges",
};

/** One change of a rest, as "HP 3 to 7 (1D6 rolled 4)". */
export function restChangeText(c: Record<string, unknown>): string {
  const name = FIELD_NAMES[String(c.field)] ?? String(c.field);
  const roll = typeof c.dice === "string" && typeof c.rolled === "number" ? ` (${c.dice} rolled ${c.rolled})` : "";
  return `${name} ${c.from} to ${c.to}${roll}`;
}

/** The answer to a rest: what changed, the rules' note, and a steal try given back. */
export function restAnswer(result: Record<string, unknown>, note: string): string {
  const kind = result.kind === "long" ? "Long" : "Short";
  const changes = Array.isArray(result.changes) ? result.changes.map((c) => restChangeText(asRecord(c))) : [];
  const lines = [`${kind} rest taken.${changes.length ? ` ${changes.join(", ")}.` : " Nothing needed to come back."}`];
  if (result.stealReset === true) lines.push("The character's try at stealing is back.");
  if (note) lines.push(`Rules note: ${note}`);
  lines.push("The app applied it; do not set these values again.");
  return lines.join("\n");
}

export function registerCharacterRestTools(server: McpServer, client: ApiClient, token: TokenRef): void {
  safeTool(
    server,
    "rest_character",
    "Take a short or a long rest for a character: the app rolls and gives back what the rules say (HP, arcana, weakened, willpower, transform charges). In a campaign a long rest may wait for the DM's release.",
    {
      character_id: z.number().int().positive().describe("Character ID"),
      kind: z.enum(REST_KINDS).describe("short or long"),
    },
    async ({ character_id, kind }) => {
      const result = asRecord(await charactersApi.restCharacter(client, token, character_id, kind));
      const rules = gameDataIfLoaded()?.rules.rest;
      const note = (kind === "long" ? rules?.longNote : rules?.shortNote) ?? "";
      return text(restAnswer(result, note));
    },
    { role: "player" },
  );

  safeTool(
    server,
    "release_long_rest",
    "Release one long rest for every character in the campaign (the DM's release when the rules make a long rest wait for the DM). Each character may then take one long rest.",
    {
      campaign_id: z.number().int().positive().describe("Campaign ID"),
    },
    async ({ campaign_id }) => {
      const result = asRecord(await campaignsApi.characterControl(client, token, campaign_id, { action: "releaseLongRest" }));
      const n = Number(result.released ?? 0);
      return text(
        n > 0
          ? `Long rest released for ${n} character${n === 1 ? "" : "s"}. Each may take one long rest (rest action long).`
          : "No character in the campaign was waiting for a long rest; nothing changed.",
      );
    },
    { role: "dm" },
  );
}
