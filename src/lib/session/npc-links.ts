import type { SessionNpc } from "@/lib/schemas/session";
import { STASH_NPC_KEYS } from "@/lib/schemas/stash";
import { linkName } from "@/lib/session/scenes";

// A stash NPC changed: every session that places the entry follows, locked
// sessions and trashed ones too.
// Read-alouds, events and turning points point at an NPC by name (linkedType
// "npc", linkedTo), so a rename moves those links. The copy of the entry's
// text on each placement is updated with them: a save tells an edit from a
// stale card by comparing with those copies. This works on stored session
// data as it is (unparsed JSON), so it changes nothing else in the lists.

/**
 * The session's NPCs after an edit of the one at `index`. The fields the
 * stash entry holds (name, role, description) change on every card of the
 * same entry in the session too, so the editor shows what the save writes.
 */
export function editNpc(npcs: SessionNpc[], index: number, patch: Partial<SessionNpc>): SessionNpc[] {
  const stashId = npcs[index]?.stashId;
  const shared = Object.fromEntries(STASH_NPC_KEYS.filter((k) => patch[k] !== undefined).map((k) => [k, patch[k]]));
  const copies = stashId !== null && stashId !== undefined && Object.keys(shared).length > 0;
  return npcs.map((n, i) => (i === index ? { ...n, ...patch } : copies && n.stashId === stashId ? { ...n, ...shared } : n));
}

/** The session lists whose entries link to an NPC (or an encounter) by name. */
export const NPC_LINK_KEYS = ["readAloud", "eventLog", "turningPoints"] as const;
export type NpcLinkKey = (typeof NPC_LINK_KEYS)[number];

type Raw = Record<string, unknown>;

const isObject = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/**
 * Whether a link element points at `name` of `linkType`, matched as the scene
 * plan matches it (buildScenePlan): trimmed and in any case.
 */
export function linksTo(el: unknown, linkType: string, name: string): boolean {
  return isObject(el) && el.linkedType === linkType && linkName(str(el.linkedTo)) === linkName(name) && linkName(name) !== "";
}

/**
 * Whether an NPC that is not being renamed already has the old or the new
 * name. The links by name could then be about that one, before or after the
 * rename, so they are left where they are. `renamed` tells the cards that
 * take the new name.
 */
export function npcNameTaken(npcs: readonly unknown[], renamed: (npc: Raw, index: number) => boolean, from: string, to: string): boolean {
  const names = new Set([linkName(from), linkName(to)]);
  return npcs.some((n, i) => isObject(n) && !renamed(n, i) && names.has(linkName(str(n.name))));
}

/**
 * What renaming stash NPC `stashId` from `from` to `to` changes in one
 * session's data: the name on its placements, and the links to the NPC by
 * the old name. The links stay when another NPC in the session has the old
 * or the new name (npcNameTaken). Returns only the keys that change (none:
 * an empty object).
 */
export function renameNpcInSession(data: Raw, stashId: number, from: string, to: string): Raw {
  const old = from.trim();
  const out: Raw = {};
  if (!old || old === to.trim()) return out;

  const npcs: unknown[] = Array.isArray(data.npcs) ? data.npcs : [];
  const placed = (n: Raw): boolean => n.stashId === stashId;
  if (npcs.some((n) => isObject(n) && placed(n) && n.name !== to)) {
    out.npcs = npcs.map((n) => (isObject(n) && placed(n) ? { ...n, name: to } : n));
  }

  if (npcNameTaken(npcs, placed, old, to)) return out;
  for (const key of NPC_LINK_KEYS) {
    const list = data[key];
    if (!Array.isArray(list) || !list.some((el) => linksTo(el, "npc", old))) continue;
    out[key] = list.map((el) => (linksTo(el, "npc", old) ? { ...el, linkedTo: to } : el));
  }
  return out;
}

/**
 * What a change of stash NPC `stashId` to `content` (its name, role and
 * description; `from` the name before) changes in one session's data: every
 * placement carries the new text, and a rename moves the links as
 * renameNpcInSession does. A placement whose name is cleared is being renamed
 * in an editor and is left as it is. Returns only the keys that change.
 */
export function syncNpcInSession(data: Raw, stashId: number, content: Raw, from: string): Raw {
  const npcs: unknown[] = Array.isArray(data.npcs) ? data.npcs : [];
  const takes = (n: unknown): n is Raw => isObject(n) && n.stashId === stashId && str(n.name).trim() !== "";
  const stale = (n: Raw): boolean => STASH_NPC_KEYS.some((k) => n[k] !== content[k]);
  const out: Raw = npcs.some((n) => takes(n) && stale(n))
    ? { npcs: npcs.map((n) => (takes(n) ? { ...n, ...Object.fromEntries(STASH_NPC_KEYS.map((k) => [k, content[k]])) } : n)) }
    : {};
  const links = renameNpcInSession({ ...data, ...out }, stashId, from, str(content.name));
  delete links.npcs;
  return { ...out, ...links };
}
