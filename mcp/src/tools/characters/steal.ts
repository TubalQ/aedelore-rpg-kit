import type { TokenRef } from "../../auth/token-ref.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ApiClient } from "../../api/client.js";
import * as charactersApi from "../../api/characters.js";
import * as campaignsApi from "../../api/campaigns.js";
import { safeTool } from "../safe-tool.js";
import { asArray, asRecord, text, textError } from "../helpers.js";
import { DM_FIELD, PLAYER_FIELD, dmValue, playerTextInline, playerValue, unframeName } from "../player-text.js";

// Stealing from companions, through the app's steal endpoint, as the sheet's
// steal dialog does: open a companion's bag (a roll), take one thing from it
// (a second roll), or close it, which spends the try. The app makes the rolls
// and keeps the try; the thief's answers never show the DC (the DM's theft log
// does). A pack row is taken whole, by what the bag shows: the take sends the
// bag item's own reference back unchanged.

type Bag = { targetId: number; targetName: string; items: Record<string, unknown>[]; minutes: number; msLeft: number };

function bagOf(view: Record<string, unknown>): Bag | null {
  const b = view.bag;
  if (!b || typeof b !== "object") return null;
  const r = b as Record<string, unknown>;
  return {
    targetId: Number(r.targetId),
    targetName: typeof r.targetName === "string" ? r.targetName : "",
    items: Array.isArray(r.items) ? r.items.filter((i): i is Record<string, unknown> => !!i && typeof i === "object") : [],
    minutes: Number(r.minutes ?? 0),
    msLeft: Number(r.msLeft ?? 0),
  };
}

function companionsOf(view: Record<string, unknown>): { id: number; name: string }[] {
  return (Array.isArray(view.companions) ? view.companions : []).flatMap((c) => {
    if (!c || typeof c !== "object") return [];
    const { id, name } = c as Record<string, unknown>;
    return typeof id === "number" ? [{ id, name: typeof name === "string" ? name : "" }] : [];
  });
}

/** A bag item's name: a pack row is the target's words, a quest item or DM equipment the DM's. */
function itemName(item: Record<string, unknown>): string {
  const name = typeof item.name === "string" ? item.name : "";
  if (item.kind === "quest") return dmValue(DM_FIELD.questItemName, name, "?");
  if (item.kind === "equipment") return dmValue(DM_FIELD.dmEquipmentName, name, "?");
  return name ? playerTextInline("inventory.name", name) : "?";
}

const KIND_LABEL: Readonly<Record<string, string>> = { quest: "quest item", equipment: "DM equipment", inventory: "pack, taken whole" };

function timeLeft(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)} min ${s % 60} s`;
}

/** The thief's view as text: the try, the companions, an open bag, failed tries against the character. Never a DC. */
export function renderStealView(view: Record<string, unknown>): string {
  const lines: string[] = [];
  const bag = bagOf(view);
  const state = view.state && typeof view.state === "object" ? (view.state as Record<string, unknown>) : null;
  if (bag) {
    lines.push(`A bag is open: ${playerValue(PLAYER_FIELD.characterName, bag.targetName, "the target")}'s, ${timeLeft(bag.msLeft)} left (it stays open ${bag.minutes} min after the roll). Take one thing (steal action take, item = its key), or close it, which spends the try.`);
    if (bag.items.length === 0) lines.push("The bag holds nothing that can be taken.");
    for (const item of bag.items) lines.push(`- ${itemName(item)} [key: ${String(item.key)}] (${KIND_LABEL[String(item.kind)] ?? String(item.kind)})`);
  } else if (view.canTry === true) {
    lines.push("The character may try to steal: one try, back after a long rest or when the DM resets it.");
  } else if (state?.done === true || view.expired === true) {
    lines.push("The try is spent until a long rest or until the DM resets it.");
  } else {
    lines.push("The character cannot try to steal now.");
  }
  const companions = companionsOf(view);
  if (!bag && companions.length) {
    lines.push(`Companions one may steal from: ${companions.map((c) => `${playerValue(PLAYER_FIELD.characterName, c.name, "Unnamed")} (id ${c.id})`).join(", ")}.`);
  }
  const noticed = Number(view.noticed ?? 0);
  if (noticed > 0) {
    lines.push(`${noticed} failed tr${noticed === 1 ? "y" : "ies"} to steal from this character not yet read (who tried is never shown). steal action seen marks them read.`);
  }
  return lines.join("\n");
}

/** The roll as the thief sees it: the die, the skill and the bonus, never the DC. */
export function rollText(roll: Record<string, unknown>): string {
  const bonus = Number(roll.bonus ?? 0);
  return `rolled ${roll.total} (d20 ${roll.natural} + skill ${roll.skill}${bonus ? ` + bonus ${bonus}` : ""}): ${roll.success === true ? "success" : "failure"}`;
}

/** The answer to an open or a take: the roll, what happened, and the view after. */
export function stealResultText(result: Record<string, unknown>): string {
  const roll = asRecord(result.roll ?? {});
  const target = playerValue(PLAYER_FIELD.characterName, result.targetName, "the target");
  const view = asRecord(result.view ?? {});
  const head =
    result.step === "open"
      ? roll.success === true
        ? `Opening ${target}'s bag: ${rollText(roll)}. The bag is open.`
        : `Opening ${target}'s bag: ${rollText(roll)}. The try is spent, and ${target} sees that someone tried (not who).`
      : roll.success !== true
        ? `Taking from ${target}: ${rollText(roll)}. Nothing moved; the try is spent, and ${target} sees that someone tried (not who).`
        : result.carried === false
          ? `Taking from ${target}: ${rollText(roll)}, but nothing moved: the thief's account is over its data budget. The try is spent.`
          : `Taking from ${target}: ${rollText(roll)}. ${typeof result.itemName === "string" ? playerTextInline("item.name", result.itemName) : "It"} is the thief's now. The try is spent.`;
  return `${head}\n\n${renderStealView(view)}`;
}

/** The bag item a take names: by its key, else by its exact name; a string answer when it is not one. */
export function findBagItem(bag: Bag, wanted: string): Record<string, unknown> | string {
  const byKey = bag.items.find((i) => i.key === wanted);
  if (byKey) return byKey;
  const name = unframeName(wanted).trim();
  const byName = bag.items.filter((i) => i.name === name);
  if (byName.length === 1) return byName[0];
  const list = bag.items.map((i) => `${itemName(i)} [key: ${String(i.key)}]`).join(", ");
  if (byName.length > 1) return `More than one thing in the bag is called that; pass its key: ${list}.`;
  return bag.items.length ? `The bag holds no such thing. It holds: ${list}.` : "The bag holds nothing that can be taken.";
}

const characterId = z.number().int().positive().describe("The thief's character ID");

export function registerCharacterStealTools(server: McpServer, client: ApiClient, token: TokenRef): void {
  safeTool(
    server,
    "get_steal_view",
    "The character's steal view: whether it may try, the companions it may steal from, an open bag's contents, and failed tries against it not yet read.",
    { character_id: characterId },
    async ({ character_id }) => text(renderStealView(asRecord(await charactersApi.getStealView(client, token, character_id)))),
    { role: "player" },
  );

  safeTool(
    server,
    "steal_open",
    "Try to open a companion's bag: the app rolls the character's skill. On a success the bag stays open for a while; on a failure the try is spent.",
    {
      character_id: characterId,
      target: z.union([z.string().min(1), z.number().int().positive()]).describe("The companion: name or character id, from the steal view"),
    },
    async ({ character_id, target }) => {
      let targetId: number;
      if (typeof target === "number" || /^\d+$/.test(target.trim())) {
        targetId = Number(target);
      } else {
        const companions = companionsOf(asRecord(await charactersApi.getStealView(client, token, character_id)));
        const name = unframeName(target).trim().toLowerCase();
        const found = companions.filter((c) => c.name.trim().toLowerCase() === name);
        if (found.length !== 1) {
          const list = companions.map((c) => `${playerValue(PLAYER_FIELD.characterName, c.name, "Unnamed")} (id ${c.id})`).join(", ");
          return textError(`${found.length > 1 ? "More than one companion is called that; pass the id." : "No companion is called that."} ${list ? `Companions: ${list}.` : "There is no companion to steal from."} Nothing was rolled.`);
        }
        targetId = found[0].id;
      }
      return text(stealResultText(asRecord(await charactersApi.stealAction(client, token, character_id, { action: "open", targetId }))));
    },
    { role: "player" },
  );

  safeTool(
    server,
    "steal_take",
    "Take one thing from the open bag: the app rolls again. A pack row is taken whole. Either way the try is spent after.",
    {
      character_id: characterId,
      item: z.string().min(1).describe("The thing: its key from the steal view, or its exact name"),
    },
    async ({ character_id, item }) => {
      const bag = bagOf(asRecord(await charactersApi.getStealView(client, token, character_id)));
      if (!bag) return textError("No bag is open: open one first (steal action open). Nothing was rolled.");
      const found = findBagItem(bag, item);
      if (typeof found === "string") return textError(`${found} Nothing was rolled.`);
      return text(stealResultText(asRecord(await charactersApi.stealAction(client, token, character_id, { action: "take", item: found.take }))));
    },
    { role: "player" },
  );

  safeTool(
    server,
    "steal_close",
    "Close an open bag without taking anything: the try is spent, with no roll.",
    { character_id: characterId },
    async ({ character_id }) => {
      const result = asRecord(await charactersApi.stealAction(client, token, character_id, { action: "close" }));
      return text(`The bag is closed.\n\n${renderStealView(asRecord(result.view ?? {}))}`);
    },
    { role: "player" },
  );

  safeTool(
    server,
    "steal_seen",
    "Mark the failed tries to steal from the character as read.",
    { character_id: z.number().int().positive().describe("Character ID") },
    async ({ character_id }) => {
      await charactersApi.stealAction(client, token, character_id, { action: "seen" });
      return text("The failed tries are marked as read.");
    },
    { role: "player" },
  );

  safeTool(
    server,
    "get_theft_log",
    "The campaign's theft log: every roll, newest first, with thief, target, what was taken, the roll and the DC.",
    { campaign_id: z.number().int().positive().describe("Campaign ID") },
    async ({ campaign_id }) => {
      const thefts = asArray(asRecord(await campaignsApi.getTheftLog(client, token, campaign_id)).thefts ?? []);
      if (thefts.length === 0) return text("No one has tried to steal in this campaign.");
      const lines = thefts.map((t) => {
        const what = t.step === "take" ? `take ${typeof t.itemName === "string" ? playerTextInline("item.name", t.itemName) : "?"}` : "open the bag";
        const bonus = Number(t.bonus ?? 0);
        const outcome = t.success === true ? (t.step === "take" && t.carried === false ? "success, nothing moved (data budget)" : "success") : "failure";
        return `- ${String(t.at)}: ${playerValue(PLAYER_FIELD.characterName, t.thief, "?")} from ${playerValue(PLAYER_FIELD.characterName, t.target, "?")}, ${what}: ${t.total} (d20 ${t.natural} + skill ${t.skill}${bonus ? ` + bonus ${bonus}` : ""}) against DC ${t.dc}, ${outcome}`;
      });
      return text(["# Theft log", "", ...lines].join("\n"));
    },
    { role: "dm" },
  );

  safeTool(
    server,
    "reset_steal",
    "Give a character its try at stealing back (as a long rest does).",
    {
      campaign_id: z.number().int().positive().describe("Campaign ID"),
      character_id: z.number().int().positive().describe("The character"),
    },
    async ({ campaign_id, character_id }) => {
      await campaignsApi.characterControl(client, token, campaign_id, { action: "resetSteal", characterId: character_id });
      return text("The character's try at stealing is back.");
    },
    { role: "dm" },
  );
}
