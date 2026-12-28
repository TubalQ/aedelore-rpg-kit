import type { TokenRef } from "../auth/token-ref.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ApiClient } from "../api/client.js";
import * as readyApi from "../api/ready-campaigns.js";
import { safeTool } from "./safe-tool.js";
import { asArray, asRecord, text } from "./helpers.js";
import { DM_FIELD, dmText, dmValue } from "./player-text.js";

// Färdiga kampanjer: campaigns an admin wrote and published, to read
// and import as the user's own. Everything in them is someone else's words,
// so each text is framed as dm-text.

const LANGUAGES = new Intl.DisplayNames(["en"], { type: "language", fallback: "code" });

/** The English name of a campaign's language code, or the value itself when it is no code. */
function languageName(lang: unknown): string {
  const code = String(lang);
  return /^[a-z]{2}$/.test(code) ? LANGUAGES.of(code) ?? code : code;
}

/** A list in a session's data; a list the session does not have is empty. */
function list(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? asArray(value) : [];
}

function names(entries: unknown, field = "name"): string {
  return list(entries)
    .map((e) => dmValue(DM_FIELD.readyCampaignText, e[field]))
    .filter(Boolean)
    .join(", ");
}

/** One session of a ready campaign in full: the story, places, people, encounters and things. */
export function renderReadySession(session: Record<string, unknown>): string {
  const data = asRecord(session.data);
  let out = `## Session ${session.sessionNumber}${session.title ? ` ${dmValue(DM_FIELD.sessionTitle, session.title)}` : ""}\n`;
  if (data.hook) out += `\n**Hook:**\n${dmText(DM_FIELD.hook, data.hook)}\n`;
  if (data.prolog) out += `\n**Prolog:**\n${dmText(DM_FIELD.prolog, data.prolog)}\n`;
  const lists: Array<[label: string, key: string, detail: string]> = [
    ["Read-alouds", "readAloud", "text"],
    ["Places", "places", "description"],
    ["NPCs", "npcs", "description"],
    ["Encounters", "encounters", "tactics"],
    ["Items", "items", "description"],
    ["Equipment", "equipment", "description"],
  ];
  for (const [label, key, detail] of lists) {
    const entries = list(data[key]);
    if (!entries.length) continue;
    out += `\n**${label}:**\n`;
    for (const e of entries) {
      const name = dmValue(DM_FIELD.readyCampaignText, e.name ?? e.title, "?");
      const enemies = key === "encounters" ? names(e.enemies) : "";
      out += `- ${name}${enemies ? ` (enemies: ${enemies})` : ""}\n`;
      if (e[detail]) out += `${dmText(DM_FIELD.readyCampaignText, e[detail])}\n`;
    }
  }
  const turningPoints = list(data.turningPoints);
  if (turningPoints.length) {
    out += `\n**Turning points:**\n`;
    for (const tp of turningPoints) {
      out += `- ${dmValue(DM_FIELD.readyCampaignText, tp.description, "?")}`;
      out += tp.consequence ? ` -> ${dmValue(DM_FIELD.readyCampaignText, tp.consequence)}\n` : "\n";
    }
  }
  return out;
}

/** A ready campaign at a glance: description, each session's hook and the stash. */
export function renderReadyCampaign(view: Record<string, unknown>): string {
  const campaign = asRecord(view.campaign);
  const sessions = list(view.sessions);
  const stash = list(view.stash);
  let out = `# ${dmValue(DM_FIELD.campaignName, campaign.name, "?")} (ID: ${campaign.id}, ${languageName(campaign.lang)})\n`;
  if (campaign.description) out += `${dmText(DM_FIELD.campaignDescription, campaign.description)}\n`;
  out += `\n## Sessions (${sessions.length})\n`;
  for (const s of sessions) {
    const data = asRecord(s.data);
    out += `- Session ${s.sessionNumber}${s.title ? ` ${dmValue(DM_FIELD.sessionTitle, s.title)}` : ""}\n`;
    if (data.hook) out += `${dmText(DM_FIELD.hook, data.hook)}\n`;
  }
  if (stash.length) {
    out += `\n## Stash (${stash.length})\n`;
    for (const e of stash) out += `- ${e.kind}: ${dmValue(DM_FIELD.readyCampaignText, asRecord(e.data).name, "?")}\n`;
  }
  out += "\nRead one session in full with its number. Importing makes the user's own copy, with the sessions as planned sessions.";
  return out;
}

export function registerReadyCampaignTools(server: McpServer, client: ApiClient, token: TokenRef): void {
  safeTool(
    server,
    "list_ready_campaigns",
    "List the ready campaigns (Färdiga kampanjer): campaigns written to be played, which the user can import as their own",
    {},
    async () => {
      const list = asArray(await readyApi.listReadyCampaigns(client, token));
      if (!list.length) return text("There are no ready campaigns yet.");
      let out = `# Ready campaigns (${list.length})\n\n`;
      for (const c of list) {
        out += `- **${dmValue(DM_FIELD.campaignName, c.name, "?")}** (ID: ${c.id}, ${languageName(c.lang)}, ${c.sessionCount} session(s))\n`;
        if (c.description) out += `${dmText(DM_FIELD.campaignDescription, c.description)}\n`;
      }
      out += "\nRead one before importing it: it holds spoilers for the players.";
      return text(out.trim());
    },
    { annotations: { readOnlyHint: true, openWorldHint: false } },
  );

  safeTool(
    server,
    "read_ready_campaign",
    "Read a ready campaign: its description, sessions and stash, or one session in full (session = its number). It is written for the DM and holds spoilers for the players.",
    {
      campaign_id: z.number().int().positive().describe("Ready campaign ID from the list"),
      session: z.number().int().positive().optional().describe("A session's number, to read it in full"),
    },
    async ({ campaign_id, session }) => {
      const view = asRecord(await readyApi.getReadyCampaign(client, token, campaign_id));
      if (session === undefined) return text(renderReadyCampaign(view).trim());
      const found = asArray(view.sessions).find((s) => s.sessionNumber === session);
      if (!found) return text(`The ready campaign has no session ${session}.`);
      return text(renderReadySession(found).trim());
    },
    { annotations: { readOnlyHint: true, openWorldHint: false } },
  );

  safeTool(
    server,
    "import_ready_campaign",
    "Import a ready campaign as the user's own new campaign, with them as its DM: its description, its sessions as planned sessions and its stash. Counts against the campaign limit.",
    { campaign_id: z.number().int().positive().describe("Ready campaign ID from the list") },
    async ({ campaign_id }) => {
      const result = asRecord(await readyApi.importReadyCampaign(client, token, campaign_id));
      return text(`Imported. The user's new campaign has ID ${result.campaignId}; the user is its DM and its sessions are planned.`);
    },
    { rateLimit: 5 },
  );
}
