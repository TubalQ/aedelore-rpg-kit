import type { TokenRef } from "../../auth/token-ref.js";
import type { ApiClient } from "../../api/client.js";
import * as campaignsApi from "../../api/campaigns.js";
import { asArray, asRecord } from "../helpers.js";

// Places live in the campaign stash: a place's name and description are
// shared by every session that visits it, and a place name means one place in
// the campaign (the app keeps the names unique). A session's place is a visit
// (day, time, visited, who sees it). A new visit from add_to_session or
// import_content with the name of a stash place is a visit of that place, and
// the answer says so; `stashId` picks one by id.
//
// Links to a place (an NPC's, item's or equipment's plannedLocation, an
// encounter's location, a read-aloud, event or turning point linked to a
// place) are still written as names; the app gives each the place's id when
// it saves. A name the call sets must therefore be a place: one the session
// visits, one added in the same call, or one in the stash. Otherwise the call
// is refused with the nearest names, and nothing is saved. A planned location
// may also be a scene (encounter) name in the session. Links the call does
// not set are left as they are, unknown names included.

type Rec = Record<string, unknown>;
export type StashPlace = { id: number; name: string; description: string };

const str = (v: unknown): string => (typeof v === "string" ? v : "");
/** A place name as the app compares it: trimmed, in any case. */
export const placeKey = (name: string): string => name.trim().toLowerCase();

export async function stashPlaces(client: ApiClient, token: TokenRef, campaignId: number): Promise<StashPlace[]> {
  return asArray(await campaignsApi.getCampaignBox(client, token, campaignId))
    .filter((e) => e.kind === "place" && typeof e.id === "number")
    .map((e) => {
      const d = asRecord(e.data);
      return { id: e.id as number, name: str(d.name), description: str(d.description) };
    });
}

export type LinkedPlaces = { ok: true; records: Rec[]; notes: string[] } | { ok: false; error: string };

/** Links new visit records to the stash places with their names (or the stashId given). */
export function linkNewPlaces(records: Rec[], places: readonly StashPlace[]): LinkedPlaces {
  const notes: string[] = [];
  const out: Rec[] = [];
  for (const rec of records) {
    let entry: StashPlace | undefined;
    if (rec.stashId !== undefined) {
      entry = places.find((p) => p.id === rec.stashId);
      if (!entry) return { ok: false, error: `stashId ${String(rec.stashId)} is not a place in this campaign's stash (see stash action "list"). Nothing was saved.` };
    } else entry = places.find((p) => placeKey(p.name) === placeKey(str(rec.name)));
    if (!entry) {
      out.push(rec);
      continue;
    }
    const ignored = str(rec.description).trim() && str(rec.description).trim() !== entry.description.trim();
    out.push({ ...rec, stashId: entry.id, name: entry.name, description: entry.description });
    const note =
      `"${entry.name}" is the stash place with that name (stash_id ${entry.id}): this is a visit to it, and its name and description are shared with every session that visits it.` +
      (ignored ? " The description passed was not used; edit_record on the place changes it everywhere." : "");
    if (!notes.includes(note)) notes.push(note);
  }
  return { ok: true, records: out, notes };
}

/** A place link a call sets: what sets it (for the message), the name, and whether a scene name will do. */
export type PlaceLink = { what: string; name: string; sceneOk: boolean };

/** What a session's links may name: its visits, the places added in the call, the stash places, and its scenes. */
export type LinkTargets = { places: string[]; scenes: string[] };

export function linkTargets(data: Rec, places: readonly StashPlace[], added: { places?: string[]; scenes?: string[] } = {}): LinkTargets {
  const names = (key: string): string[] => (Array.isArray(data[key]) ? (data[key] as unknown[]) : []).map((x) => str(asRecord(x).name)).filter((n) => n.trim());
  return {
    places: [...new Set([...names("places"), ...(added.places ?? []), ...places.map((p) => p.name)])],
    scenes: [...new Set([...names("encounters"), ...(added.scenes ?? [])])],
  };
}

/** The names closest to `name`: those that contain it or are contained in it, else the first few. */
function nearest(name: string, pool: readonly string[]): string[] {
  const k = placeKey(name);
  const close = pool.filter((p) => placeKey(p).includes(k) || k.includes(placeKey(p)));
  return (close.length ? close : [...pool].sort((a, b) => a.localeCompare(b))).slice(0, 8);
}

/**
 * The refusal for the place links that name no place (or, where a scene will
 * do, no scene), or null when every link is fine. An empty name is no link.
 */
export function placeLinkError(links: readonly PlaceLink[], targets: LinkTargets): string | null {
  const known = new Set(targets.places.map(placeKey));
  const scenes = new Set(targets.scenes.map(placeKey));
  const bad = links.filter((l) => l.name.trim() && !known.has(placeKey(l.name)) && !(l.sceneOk && scenes.has(placeKey(l.name))));
  if (bad.length === 0) return null;
  const lines = bad.map((l) => {
    const pool = l.sceneOk ? [...targets.places, ...targets.scenes] : targets.places;
    const hint = nearest(l.name, pool);
    return `- ${l.what}: "${l.name}" is no place${l.sceneOk ? " or scene" : ""} in this session or the campaign stash.${hint.length ? ` Nearest: ${hint.map((h) => `"${h}"`).join(", ")}.` : " There are no places yet."}`;
  });
  return `Nothing was saved. A place link must name a place exactly (add the place first, or pick one of the names):\n${lines.join("\n")}`;
}
