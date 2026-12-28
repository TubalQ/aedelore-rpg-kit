import type { TokenRef } from "../auth/token-ref.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ApiClient } from "../api/client.js";
import { clockTime, withSession, text, textError } from "./helpers.js";
import {
  placeSchema,
  npcSchema,
  encounterSchema,
  readAloudSchema,
  itemSchema,
  equipmentSchema,
  linkedTypeEnum,
  dayNumber,
  timeEnum,
  visibleToInput,
  clampEncounterStatus,
  DM_NOTE_CATEGORIES,
  DEFAULT_DM_NOTE_CATEGORY,
} from "./session/schemas.js";
import { invalidBonusMessage, parseBonusStrings, weaponAbility, type BaseWeaponAbility } from "./equipment-input.js";
import { baseWeaponAbility } from "../game-data/loader.js";
import { safeTool } from "./safe-tool.js";
import { linkNewNpcs } from "./session/stash-npcs.js";
import { linkNewPlaces, linkTargets, placeLinkError, stashPlaces, type PlaceLink } from "./session/stash-places.js";
import { GAME } from "../prompts/game.js";

// ---------------------------------------------------------------------------
// Per-item normalization - the runtime flags each new entry starts with
// (visited/status/found/...). Used by BOTH import_content (bulk) and the
// individual add_* tools so they can never drift. The app fills every other
// default from its schema.
// ---------------------------------------------------------------------------

type Rec = Record<string, unknown>;

function normalizePlace(p: Rec): Rec {
  return { ...p, visited: false, notes: "" };
}

function normalizeNpc(n: Rec): Rec {
  return { ...n, actualLocation: "", status: "unused", notes: "" };
}

function normalizeEnemy(e: Rec): Rec {
  return {
    ...e,
    disposition: (e.disposition as string) || "enemy",
    hp: Number(e.hp) || 0,
    maxHp: Number(e.maxHp ?? e.hp) || 0,
  };
}

function normalizeEncounter(enc: Rec): Rec {
  return {
    ...enc,
    status: clampEncounterStatus(enc.status),
    notes: "",
    enemies: ((enc.enemies || []) as Rec[]).map(normalizeEnemy),
  };
}

function normalizeReadAloud(ra: Rec): Rec {
  return { ...ra, read: false };
}

function normalizeItem(item: Rec): Rec {
  return { ...item, actualLocation: "", found: false, givenTo: "", notes: "" };
}

type EquipmentInput = Rec & { type: string; bonuses?: string[]; hp?: number; ability?: string; baseWeapon?: string };

/** Session loot entry, or the bonus strings that could not be parsed. */
export function normalizeEquipment(
  eq: EquipmentInput,
  baseAbility: BaseWeaponAbility = baseWeaponAbility,
): { ok: true; value: Rec } | { ok: false; invalid: string[] } {
  const { bonuses, invalid } = parseBonusStrings(eq.bonuses ?? []);
  if (invalid.length) return { ok: false, invalid };
  const { ability: _given, ...rest } = eq;
  const ability = weaponAbility(eq.type, eq.ability, eq.baseWeapon, baseAbility);
  return {
    ok: true,
    value: { ...rest, ...(ability ? { ability } : {}), bonuses, maxHp: eq.hp ?? 0, givenTo: "", visibleTo: eq.visibleTo ?? "dm" },
  };
}

/** How new places and place links meet the campaign stash (see session/stash-places.ts). */
export const PLACE_STASH_RULE =
  "A place lives in the campaign stash and its name is unique in the campaign: a new place with the name of a stash place is a visit to it (its name and description are shared with every session that visits it; the answer says so), stashId picks one by id. A place link (plannedLocation, location, linkedTo of a place) must name a place in the session, in the same call or in the stash, else nothing is saved.";

/** How new NPC records meet the campaign stash (see session/stash-npcs.ts). */
export const NPC_STASH_RULE =
  "An NPC lives in the campaign stash: a new NPC with exactly the name of one stash NPC is linked to it (its name, role and description are shared with every session that has it; the answer says so), new: true makes a separate NPC, stashId picks one by id.";

// Append one item to a session data array (creating it if missing).
function pushTo(data: Rec, key: string, item: Rec): void {
  data[key] = [...((data[key] || []) as Rec[]), item];
}

/**
 * The tools find a record by its name (title for read-alouds), and by day
 * and time when names repeat. A second record with the same name, day and
 * time can never be reached again, not even to delete it, so it is refused.
 */
const sameSlot = (a: Rec, b: Rec, keyField: string): boolean =>
  String(a[keyField] ?? "").trim() === String(b[keyField] ?? "").trim() &&
  String(a.day ?? "") === String(b.day ?? "") &&
  String(a.time ?? "") === String(b.time ?? "");

function duplicateMessage(data: Rec, key: string, item: Rec, keyField = "name"): string | null {
  const existing = (data[key] || []) as Rec[];
  if (!existing.some((x) => sameSlot(x, item, keyField))) return null;
  return `"${String(item[keyField])}" already exists on day ${String(item.day ?? "-")} ${String(item.time ?? "")}. Change that one with edit_record, or use another name, day or time.`;
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export function registerSessionContentTools(
  server: McpServer,
  client: ApiClient,
  token: TokenRef,
): void {
  // -------------------------------------------------------------------------
  // add_dm_note
  // -------------------------------------------------------------------------
  safeTool(
    server,
    "add_dm_note",
    "Add a private DM note to a session. These are NEVER shown to players -- use for internal tracking, hidden plot threads, NPC motivations, planned twists, mechanic tracking, and session continuity notes.",
    {
      session_id: z.number().int().positive().describe("Session ID"),
      text: z.string().describe("Note content"),
      category: z
        .enum(DM_NOTE_CATEGORIES)
        .optional()
        .describe(
          "Note category: plot (hidden story threads), mechanic (HP/resource tracking), npc (secret motivations), plan (upcoming events), reminder (things to remember)",
        ),
    },
    async ({ session_id, text: noteText, category }) => {
      return withSession(client, token, session_id as number, async (data) => {
        if (!data.dmNotes) data.dmNotes = [];
        const dmNotes = data.dmNotes as Array<Record<string, unknown>>;

        const timestamp = clockTime();

        const cat = category ?? DEFAULT_DM_NOTE_CATEGORY;
        dmNotes.push({ timestamp, text: noteText, category: cat });

        return text(`DM note added [${cat}]: "${noteText}"`);
      });
    },
    { role: "dm" },
  );

  // -------------------------------------------------------------------------
  // add_event
  // -------------------------------------------------------------------------
  safeTool(
    server,
    "add_event",
    "Add an event log entry to a session",
    {
      session_id: z.number().int().positive().describe("Session ID"),
      text: z.string().describe("Event description"),
      linked_type: linkedTypeEnum.optional().describe("What this event is linked to"),
      linked_to: z
        .string()
        .optional()
        .describe("Name of the linked place/encounter/NPC"),
      visible_to: visibleToInput.optional(),
      day: dayNumber.optional().describe("In-game day it happened (see get_table)"),
      time: timeEnum.optional().describe("Time of day it happened (see get_table)"),
    },
    async ({ session_id, text: eventText, linked_type, linked_to, visible_to, day, time }) => {
      return withSession(client, token, session_id as number, async (data, session) => {
        if (!data.eventLog) data.eventLog = [];
        const eventLog = data.eventLog as Array<Record<string, unknown>>;

        const timestamp = clockTime();

        const entry: Record<string, unknown> = {
          timestamp,
          text: eventText,
          visibleTo: visible_to || "all",
        };
        if (linked_type) entry.linkedType = linked_type;
        if (linked_to) entry.linkedTo = linked_to;
        if (day !== undefined) entry.day = String(day);
        if (time) entry.time = time;
        if (linked_type === "place" && linked_to) {
          const bad = placeLinkError([{ what: "linked_to", name: linked_to, sceneOk: false }], linkTargets(data, await stashPlaces(client, token, Number(session.campaignId))));
          if (bad) return textError(bad);
        }

        eventLog.push(entry);

        return text(`Event added${day !== undefined || time ? ` (${[day !== undefined && `day ${day}`, time].filter(Boolean).join(", ")})` : ""}: "${eventText}"`);
      });
    },
    { role: "dm" },
  );

  // -------------------------------------------------------------------------
  // add_turning_point
  // -------------------------------------------------------------------------
  safeTool(
    server,
    "add_turning_point",
    "Add a turning point to a session",
    {
      session_id: z.number().int().positive().describe("Session ID"),
      description: z.string().describe("What happened"),
      consequence: z.string().optional().describe("What this leads to"),
      linked_type: linkedTypeEnum.optional(),
      linked_to: z.string().optional(),
      visible_to: visibleToInput.optional(),
      day: dayNumber.optional().describe("In-game day it happened (see get_table)"),
      time: timeEnum.optional().describe("Time of day it happened (see get_table)"),
    },
    async ({ session_id, description, consequence, linked_type, linked_to, visible_to, day, time }) => {
      return withSession(client, token, session_id as number, async (data, session) => {
        if (!data.turningPoints) data.turningPoints = [];
        const turningPoints = data.turningPoints as Array<Record<string, unknown>>;

        const entry: Record<string, unknown> = {
          description,
          consequence: consequence || "",
          visibleTo: visible_to || "all",
        };
        if (linked_type) entry.linkedType = linked_type;
        if (linked_to) entry.linkedTo = linked_to;
        if (day !== undefined) entry.day = String(day);
        if (time) entry.time = time;
        if (linked_type === "place" && linked_to) {
          const bad = placeLinkError([{ what: "linked_to", name: linked_to, sceneOk: false }], linkTargets(data, await stashPlaces(client, token, Number(session.campaignId))));
          if (bad) return textError(bad);
        }

        turningPoints.push(entry);

        return text(`Turning point added: "${description}"`);
      });
    },
    { role: "dm" },
  );

  // -------------------------------------------------------------------------
  // import_content
  // -------------------------------------------------------------------------
  // The rules stand once in the description, not on every field (this
  // was the largest tool, ~8 500 characters).
  const bare = { day: dayNumber, time: timeEnum, visibleTo: visibleToInput.optional() };
  safeTool(
    server,
    "import_content",
    'Import AI-generated content into a session. EVERY record MUST have day (integer) and time (dawn/morning/noon/afternoon/dusk/evening/night), the same day and time as the place or record it links to. NPCs and items need plannedLocation, encounters location (EXACT place names; items may name an encounter), readAloud linkedType + linkedTo. Define places first. Every record also takes visibleTo: "all" (default), "dm" or a list of character names. ' + PLACE_STASH_RULE + " " + NPC_STASH_RULE,
    {
      session_id: z.number().int().positive().describe("Session ID"),
      content: z
        .object({
          hook: z.string().optional(),
          places: z.array(placeSchema.extend(bare)).optional(),
          npcs: z.array(npcSchema.extend({ ...bare, plannedLocation: z.string() })).optional(),
          encounters: z.array(encounterSchema.extend({ ...bare, location: z.string() })).optional(),
          readAloud: z.array(readAloudSchema.extend({ ...bare, linkedTo: z.string() })).optional(),
          items: z.array(itemSchema.extend({ ...bare, plannedLocation: z.string() })).optional(),
          equipment: z
            .array(equipmentSchema)
            .optional()
            .describe("DM Special Equipment (weapons/armor with stats, rarity, bonuses)"),
        })

    },
    async ({ session_id, content }) => {
      // Validate everything that can fail BEFORE touching the session.
      const equipment: Rec[] = [];
      for (const eq of content.equipment ?? []) {
        const normalized = normalizeEquipment(eq);
        if (!normalized.ok) return textError(`Equipment "${eq.name}": ${invalidBonusMessage(normalized.invalid)}`);
        equipment.push(normalized.value);
      }

      // Through withSession: serialised with the other session tools and only
      // the keys that actually changed are sent (no full-blob overwrite).
      return withSession(client, token, session_id, async (data, session, done) => {
        const names = (key: string, field = "name"): string[] =>
          ((data[key] || []) as Rec[]).map((x) => x[field] as string);
        const allEncounters = [...names("encounters"), ...(content.encounters ?? []).map((e) => e.name)];
        const allNpcs = [...names("npcs"), ...(content.npcs ?? []).map((n) => n.name)];
        const warnings: string[] = [];

        // Places: a new place with a stash place's name is a visit to it, and
        // every place link must name a place (session/stash-places.ts).
        const stash = await stashPlaces(client, token, Number(session.campaignId));
        const placeLinks = linkNewPlaces((content.places ?? []) as Rec[], stash);
        if (!placeLinks.ok) return textError(placeLinks.error);
        const targets = linkTargets(data, stash, { places: placeLinks.records.map((p) => String(p.name)), scenes: (content.encounters ?? []).map((e) => e.name) });
        const links: PlaceLink[] = [
          ...(content.npcs ?? []).map((n) => ({ what: `NPC "${n.name}" plannedLocation`, name: n.plannedLocation, sceneOk: true })),
          ...(content.encounters ?? []).map((e) => ({ what: `Encounter "${e.name}" location`, name: e.location, sceneOk: false })),
          ...(content.items ?? []).map((i) => ({ what: `Item "${i.name}" plannedLocation`, name: i.plannedLocation, sceneOk: true })),
          ...(content.readAloud ?? []).filter((r) => r.linkedType === "place").map((r) => ({ what: `Read-aloud "${r.title}" linkedTo`, name: r.linkedTo, sceneOk: false })),
          ...(content.equipment ?? []).map((eq) => ({ what: `Equipment "${eq.name}" plannedLocation`, name: String((eq as Rec).plannedLocation ?? ""), sceneOk: true })),
        ];
        const badLinks = placeLinkError(links, targets);
        if (badLinks) return textError(badLinks);

        const otherTargets: Record<string, string[]> = { encounter: allEncounters, npc: allNpcs };
        for (const ra of content.readAloud ?? []) {
          if (ra.linkedType !== "place" && ra.linkedTo && !otherTargets[ra.linkedType].includes(ra.linkedTo)) {
            warnings.push(`Read-aloud "${ra.title}" links to unknown ${ra.linkedType} "${ra.linkedTo}"`);
          }
        }

        // Nothing is saved when anything would be a duplicate, also
        // within this import.
        const dupes: string[] = [];
        const probe: Rec = { places: [...((data.places || []) as Rec[])], npcs: [...((data.npcs || []) as Rec[])], encounters: [...((data.encounters || []) as Rec[])], readAloud: [...((data.readAloud || []) as Rec[])], items: [...((data.items || []) as Rec[])] };
        const lists: Array<[string, Rec[], string]> = [
          ["places", placeLinks.records, "name"],
          ["npcs", (content.npcs ?? []) as Rec[], "name"],
          ["encounters", (content.encounters ?? []) as Rec[], "name"],
          ["readAloud", (content.readAloud ?? []) as Rec[], "title"],
          ["items", (content.items ?? []) as Rec[], "name"],
        ];
        for (const [key, recs, keyField] of lists) {
          for (const rec of recs) {
            const dup = duplicateMessage(probe, key, rec, keyField);
            if (dup) dupes.push(`${key}: ${dup}`);
            pushTo(probe, key, rec);
          }
        }
        if (dupes.length) return textError(`Nothing imported. Duplicates:\n${dupes.join("\n")}`);

        const npcLinks = await linkNewNpcs(client, token, Number(session.campaignId), (content.npcs ?? []) as Rec[], done);
        if (!npcLinks.ok) return textError(npcLinks.error);
        // A record linked by stashId takes the entry's name: checked again under that name.
        const npcProbe: Rec = { npcs: [...((data.npcs || []) as Rec[])] };
        for (const rec of npcLinks.records) {
          const dup = duplicateMessage(npcProbe, "npcs", rec);
          if (dup) dupes.push(`npcs: ${dup}`);
          pushTo(npcProbe, "npcs", rec);
        }
        if (dupes.length) return textError(`Nothing imported. Duplicates:\n${dupes.join("\n")}`);

        if (content.hook) data.hook = content.hook;
        for (const p of placeLinks.records) pushTo(data, "places", normalizePlace(p));
        for (const n of npcLinks.records) pushTo(data, "npcs", normalizeNpc(n));
        for (const e of content.encounters ?? []) pushTo(data, "encounters", normalizeEncounter(e));
        for (const r of content.readAloud ?? []) pushTo(data, "readAloud", normalizeReadAloud(r));
        for (const i of content.items ?? []) pushTo(data, "items", normalizeItem(i));
        for (const eq of equipment) pushTo(data, "equipment", eq);

        const counts = [
          content.hook ? "hook" : "",
          content.places?.length ? `${content.places.length} places` : "",
          content.npcs?.length ? `${content.npcs.length} NPCs` : "",
          content.encounters?.length ? `${content.encounters.length} encounters` : "",
          content.readAloud?.length ? `${content.readAloud.length} read-aloud` : "",
          content.items?.length ? `${content.items.length} items` : "",
          equipment.length ? `${equipment.length} equipment` : "",
        ].filter(Boolean);

        let msg = `Imported: ${counts.join(", ") || "nothing"}`;
        if (placeLinks.notes.length) msg += `\n\nPlaces and the stash:\n${placeLinks.notes.join("\n")}`;
        if (npcLinks.notes.length) msg += `\n\nNPCs and the stash:\n${npcLinks.notes.join("\n")}`;
        if (warnings.length) msg += `\n\nWarnings:\n${warnings.join("\n")}`;
        msg +=
          `\n\nReminder: All locations and creatures must exist in ${GAME.name}. If you used any names you haven't verified, call get_world_lore("the world") or get_world_lore("bestiary") to check.`;
        return text(msg);
      });
    },
    { role: "dm", rateLimit: 10 },
  );

  // -------------------------------------------------------------------------
  // Individual add_* tools - add ONE piece of prep content at a time (mid-run),
  // as an alternative to the bulk import_content. Same schemas, same day/time
  // and link rules: a place link that names no place is refused (like
  // import_content), other bad links warn but still save.
  // -------------------------------------------------------------------------

  safeTool(
    server,
    "add_place",
    `Add a single place (a location container) to a session. Add places BEFORE the NPCs/encounters/items that link to them. Requires day + time. ${PLACE_STASH_RULE}`,
    { session_id: z.number().int().positive().describe("Session ID"), ...placeSchema.shape },
    async ({ session_id, ...place }) =>
      withSession(client, token, session_id as number, async (data, session) => {
        const links = linkNewPlaces([place as Rec], await stashPlaces(client, token, Number(session.campaignId)));
        if (!links.ok) return textError(links.error);
        const record = links.records[0];
        const dup = duplicateMessage(data, "places", record);
        if (dup) return textError(dup);
        pushTo(data, "places", normalizePlace(record));
        return text(`Place added: "${String(record.name)}" (day ${place.day} ${place.time}).${links.notes.length ? ` ${links.notes.join(" ")}` : ""}`);
      }),
    { role: "dm" },
  );

  safeTool(
    server,
    "add_npc",
    `Add a single NPC to a session. day + time MUST match its place; plannedLocation is the EXACT place name. ${NPC_STASH_RULE}`,
    { session_id: z.number().int().positive().describe("Session ID"), ...npcSchema.shape },
    async ({ session_id, ...npc }) =>
      withSession(client, token, session_id as number, async (data, session, done) => {
        const bad = placeLinkError([{ what: "plannedLocation", name: npc.plannedLocation, sceneOk: true }], linkTargets(data, await stashPlaces(client, token, Number(session.campaignId))));
        if (bad) return textError(bad);
        const links = await linkNewNpcs(client, token, Number(session.campaignId), [npc as Rec], done);
        if (!links.ok) return textError(links.error);
        const record = links.records[0];
        const dup = duplicateMessage(data, "npcs", record);
        if (dup) return textError(dup);
        pushTo(data, "npcs", normalizeNpc(record));
        return text(`NPC added: "${String(record.name)}".${links.notes.length ? ` ${links.notes.join(" ")}` : ""}`);
      }),
    { role: "dm" },
  );

  safeTool(
    server,
    "add_encounter",
    "Add a single encounter to a session. day + time MUST match its place; location is the EXACT place name. Enemies carry stats (hp/atkBonus/dmg).",
    { session_id: z.number().int().positive().describe("Session ID"), ...encounterSchema.shape },
    async ({ session_id, ...enc }) =>
      withSession(client, token, session_id as number, async (data, session) => {
        const bad = placeLinkError([{ what: "location", name: enc.location, sceneOk: false }], linkTargets(data, await stashPlaces(client, token, Number(session.campaignId))));
        if (bad) return textError(bad);
        const dup = duplicateMessage(data, "encounters", enc as Rec);
        if (dup) return textError(dup);
        pushTo(data, "encounters", normalizeEncounter(enc as Rec));
        return text(`Encounter added: "${enc.name}".`);
      }),
    { role: "dm" },
  );

  safeTool(
    server,
    "add_readaloud",
    "Add a single read-aloud (atmospheric text) to a session. linkedType + linkedTo point at the EXACT place/encounter/NPC name; day + time must match it.",
    { session_id: z.number().int().positive().describe("Session ID"), ...readAloudSchema.shape },
    async ({ session_id, ...ra }) =>
      withSession(client, token, session_id as number, async (data, session) => {
        let warn = "";
        if (ra.linkedType === "place") {
          const bad = placeLinkError([{ what: "linkedTo", name: ra.linkedTo, sceneOk: false }], linkTargets(data, await stashPlaces(client, token, Number(session.campaignId))));
          if (bad) return textError(bad);
        } else {
          const pool = ((data[ra.linkedType === "encounter" ? "encounters" : "npcs"] || []) as Rec[]).map((x) => x.name as string);
          if (!pool.includes(ra.linkedTo as string)) warn = ` Warning: links to unknown ${ra.linkedType} "${ra.linkedTo}".`;
        }
        const dup = duplicateMessage(data, "readAloud", ra as Rec, "title");
        if (dup) return textError(dup);
        pushTo(data, "readAloud", normalizeReadAloud(ra as Rec));
        return text(`Read-aloud added: "${ra.title}".${warn}`);
      }),
    { role: "dm" },
  );

  safeTool(
    server,
    "add_item",
    "Add a single story item to a session. day + time MUST match its place/encounter; plannedLocation is the EXACT place or encounter name.",
    { session_id: z.number().int().positive().describe("Session ID"), ...itemSchema.shape },
    async ({ session_id, ...item }) =>
      withSession(client, token, session_id as number, async (data, session) => {
        const bad = placeLinkError([{ what: "plannedLocation", name: item.plannedLocation, sceneOk: true }], linkTargets(data, await stashPlaces(client, token, Number(session.campaignId))));
        if (bad) return textError(bad);
        const dup = duplicateMessage(data, "items", item as Rec);
        if (dup) return textError(dup);
        pushTo(data, "items", normalizeItem(item as Rec));
        return text(`Item added: "${item.name}".`);
      }),
    { role: "dm" },
  );

  safeTool(
    server,
    "add_equipment",
    "Add a single piece of DM special equipment (weapon/armor/shield/misc with stats, rarity, bonuses) to a session's loot pool. Hidden from players until given or revealed.",
    { session_id: z.number().int().positive().describe("Session ID"), ...equipmentSchema.shape },
    async ({ session_id, ...eq }) =>
      withSession(client, token, session_id as number, async (data) => {
        const normalized = normalizeEquipment(eq);
        if (!normalized.ok) return textError(invalidBonusMessage(normalized.invalid));
        pushTo(data, "equipment", normalized.value);
        return text(`Equipment added: "${eq.name}" (${eq.type}, ${eq.rarity ?? "common"}).`);
      }),
    { role: "dm" },
  );
}
