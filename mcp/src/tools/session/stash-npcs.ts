import type { TokenRef } from "../../auth/token-ref.js";
import type { ApiClient } from "../../api/client.js";
import * as campaignsApi from "../../api/campaigns.js";
import { asArray, asRecord } from "../helpers.js";

// NPCs live in the campaign stash: name, role and
// description are shared by every session that places the NPC. A new NPC
// record from add_to_session or import_content is linked to the stash NPC
// with exactly its name when precisely one has it, and the answer says so;
// `new: true` makes a separate NPC instead, and `stashId` picks one by id.
// Records without a link get their own entry when the app saves the session.

type Rec = Record<string, unknown>;
type StashNpc = { id: number; name: string; role: string; description: string };

const str = (v: unknown): string => (typeof v === "string" ? v : "");

async function stashNpcs(client: ApiClient, token: TokenRef, campaignId: number): Promise<StashNpc[]> {
  return asArray(await campaignsApi.getCampaignBox(client, token, campaignId))
    .filter((e) => e.kind === "npc" && typeof e.id === "number")
    .map((e) => {
      const d = asRecord(e.data);
      return { id: e.id as number, name: str(d.name), role: str(d.role), description: str(d.description) };
    });
}

/** The record linked to an entry: the entry's shared fields win over what was passed. */
function linked(rec: Rec, entry: StashNpc): Rec {
  return { ...rec, stashId: entry.id, name: entry.name, role: entry.role, description: entry.description };
}

/** What the passed role or description would have changed: they are not used once linked. */
function unused(rec: Rec, entry: StashNpc): string[] {
  return (["role", "description"] as const).filter((k) => str(rec[k]).trim() && str(rec[k]).trim() !== entry[k].trim());
}

export type LinkedNpcs = { ok: true; records: Rec[]; notes: string[] } | { ok: false; error: string };

/**
 * Links new NPC records to the campaign's stash NPCs. Records with the same
 * name in one call are the same NPC. A name no stash NPC has, given to
 * several records, gets one new entry made here (`done` reports it if the
 * save fails afterwards), so that the records stay one NPC.
 */
export async function linkNewNpcs(
  client: ApiClient,
  token: TokenRef,
  campaignId: number,
  records: Rec[],
  done: (note: string) => void,
): Promise<LinkedNpcs> {
  const out = records.map(({ new: _new, ...rest }) => rest as Rec);
  if (out.length === 0) return { ok: true, records: out, notes: [] };
  const entries = await stashNpcs(client, token, campaignId);
  const notes: string[] = [];

  const groups = new Map<string, number[]>();
  for (const [i, rec] of records.entries()) {
    if (rec.stashId !== undefined) {
      const entry = entries.find((e) => e.id === rec.stashId);
      if (!entry) return { ok: false, error: `stashId ${String(rec.stashId)} is not an NPC in this campaign's stash (see stash action "list"). Nothing was saved.` };
      out[i] = linked(out[i], entry);
      notes.push(`"${entry.name}" is stash NPC ${entry.id}: its name, role and description are the stash's.`);
      continue;
    }
    if (rec.new === true) continue;
    const name = str(rec.name).trim();
    groups.set(name, [...(groups.get(name) ?? []), i]);
  }

  for (const [name, indexes] of groups) {
    const matches = entries.filter((e) => e.name.trim() === name);
    if (matches.length === 1) {
      const entry = matches[0];
      const ignored = [...new Set(indexes.flatMap((i) => unused(records[i], entry)))];
      for (const i of indexes) out[i] = linked(out[i], entry);
      notes.push(
        `"${name}" is linked to the stash NPC with that name (stash_id ${entry.id}): name, role and description are shared with every session that has it.` +
          (ignored.length ? ` The ${ignored.join(" and ")} passed were not used; edit_record changes them everywhere.` : "") +
          " Pass new: true for a separate NPC with the same name.",
      );
      continue;
    }
    if (matches.length > 1) {
      notes.push(`Several stash NPCs are named "${name}" (stash_id ${matches.map((e) => e.id).join(", ")}): "${name}" is a new NPC. Pass stashId to use one of them.`);
    }
    if (indexes.length < 2) continue;
    const first = records[indexes[0]];
    const row = asRecord(
      await campaignsApi.createStashEntry(client, token, campaignId, {
        kind: "npc",
        data: { name, role: str(first.role), description: str(first.description) },
      }),
    );
    if (typeof row.id !== "number") return { ok: false, error: `The stash did not take the NPC "${name}". Nothing was saved.` };
    const entry: StashNpc = { id: row.id, name, role: str(first.role), description: str(first.description) };
    done(`Stash NPC "${name}" was made (stash_id ${entry.id}).`);
    for (const i of indexes) out[i] = linked(out[i], entry);
    notes.push(`"${name}" stands ${indexes.length} times and is one new stash NPC (stash_id ${entry.id}).`);
  }
  return { ok: true, records: out, notes };
}
