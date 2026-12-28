import { NPC_FROM_COPY_KEY } from "@/lib/schemas/stash";
import { renameNpcInSession } from "@/lib/session/npc-links";

// Merging a campaign's NPC duplicates into one stash entry each, the last
// step of putting NPCs in the stash. Before the stash held NPCs, the same NPC
// stood as a separate copy in every session. Those copies are grouped per
// campaign on their name and their text: only copies with the same role and
// description are one NPC entry. A DM often rewrites an NPC's description
// session by session (where the story stands then), so copies whose text
// differs keep it: each text becomes its own entry, and no text is lost (the
// stash has no way to merge entries, so they stand as entries with one name). Within a group the name's spelling
// (case, spaces) comes from the copy in the session changed last.
// Disposition, place, time, met or not stay on every card. A dry run lists
// the groups and how their texts differ, for approval before anything is
// written.
//
// A copy is a card with no NPC entry, or a card whose entry was made from a
// copy at a session save (NPC_FROM_COPY_KEY). Cards of any other entry belong
// to an NPC someone made on purpose: they are never merged, and no such entry
// is removed or rewritten. Sessions in the trash count as any other, so that
// they are right if they are restored.
//
// This works on stored session data as it is (unparsed JSON) and changes
// only the npcs list and the links to renamed NPCs.

type Raw = Record<string, unknown>;

/** `changedAt`: the session's last change (updated_at), in milliseconds. */
export type MergeSession = { id: number; sessionNumber: number; title: string; deleted: boolean; changedAt: number; data: Raw };
export type MergeEntry = { id: number; data: Raw };

export type NpcText = { name: string; role: string; description: string };

/** One card in a group: where it stands and its text as the session shows it. */
export type MergeCard = { sessionId: number; sessionNumber: number; index: number; stashId: number | null; text: NpcText };

export type MergeGroup = {
  /** The name key: the name, trimmed and in lower case (what --skip names). */
  key: string;
  cards: MergeCard[];
  /** The text the entry gets: the group's role and description, the name as the session changed last spells it. */
  text: NpcText;
  /** The entry kept for the group (one made from a copy), or null when one is made. */
  keep: number | null;
  /** The group's other entries made from copies; nothing points at them afterwards and they are removed. */
  remove: number[];
  /** Entries made on purpose with the same name: left as they are, listed for the DM. */
  sameName: number[];
  /** The different spellings in the group (the role and description are the same), with the sessions that have each. */
  variants: { text: NpcText; sessions: number[] }[];
  /** How many other groups of the campaign have the same name with another text (each its own entry). */
  otherTexts: number;
};

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const isObject = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
export const mergeKey = (name: string): string => name.trim().toLowerCase();
const textOf = (v: Raw): NpcText => ({ name: str(v.name).trim(), role: str(v.role), description: str(v.description) });
const sameText = (a: NpcText, b: NpcText): boolean => a.name === b.name && a.role === b.role && a.description === b.description;
/** Copies are one NPC when the name (as a key) and the role and description are the same. */
const groupKey = (t: NpcText): string => JSON.stringify([mergeKey(t.name), t.role.trim(), t.description.trim()]);
const sameContent = (a: NpcText, b: NpcText): boolean => groupKey(a) === groupKey(b);
export const isFromCopy = (e: MergeEntry): boolean => e.data[NPC_FROM_COPY_KEY] === true;

/**
 * The groups of one campaign. A card linked to an entry made from a copy shows
 * the entry's text (as the app reads it), so it is grouped on that. Cards with
 * no name are left out, and so are groups in `skip` (keys).
 */
export function planNpcMerge(sessions: MergeSession[], entries: MergeEntry[], skip: ReadonlySet<string> = new Set()): MergeGroup[] {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const groups = new Map<string, MergeCard[]>();
  for (const s of sessions) {
    const npcs = Array.isArray(s.data.npcs) ? s.data.npcs : [];
    npcs.forEach((n, index) => {
      if (!isObject(n)) return;
      const entry = typeof n.stashId === "number" ? byId.get(n.stashId) : undefined;
      // A card of an entry made on purpose is that NPC already.
      if (entry && !isFromCopy(entry)) return;
      const text = entry ? textOf(entry.data) : textOf(n);
      if (!text.name) return;
      const key = groupKey(text);
      groups.set(key, [...(groups.get(key) ?? []), { sessionId: s.id, sessionNumber: s.sessionNumber, index, stashId: entry ? entry.id : null, text }]);
    });
  }

  const byIdSession = new Map(sessions.map((s) => [s.id, s]));
  const out: MergeGroup[] = [];
  const textsPerName = new Map<string, number>();
  for (const cards of groups.values()) {
    const name = mergeKey(cards[0].text.name);
    textsPerName.set(name, (textsPerName.get(name) ?? 0) + 1);
  }
  for (const cards of groups.values()) {
    const key = mergeKey(cards[0].text.name);
    if (skip.has(key)) continue;
    // The session changed last that is not in the trash (moving a session to
    // the trash changes it too), else the one changed last of all; its last card.
    const live = cards.filter((c) => !byIdSession.get(c.sessionId)?.deleted);
    const pool = live.length > 0 ? live : cards;
    const changedAt = (c: MergeCard): number => byIdSession.get(c.sessionId)?.changedAt ?? 0;
    const later = (a: MergeCard, b: MergeCard): boolean =>
      changedAt(b) !== changedAt(a) ? changedAt(b) > changedAt(a) : b.sessionNumber !== a.sessionNumber ? b.sessionNumber > a.sessionNumber : b.index > a.index;
    const latest = pool.reduce((a, b) => (later(a, b) ? b : a));
    const named = entries.filter((e) => mergeKey(str(e.data.name)) === key);
    // Entries made from copies belong to this group only when their text is the group's.
    const sameCopies = named.filter((e) => isFromCopy(e) && sameContent(textOf(e.data), latest.text));
    const fromCopies = [...new Set([...cards.map((c) => c.stashId).filter((id): id is number => id !== null), ...sameCopies.map((e) => e.id)])].sort((a, b) => a - b);
    const keep = latest.stashId ?? fromCopies[0] ?? null;
    const variants: MergeGroup["variants"] = [];
    for (const c of cards) {
      const v = variants.find((x) => sameText(x.text, c.text));
      if (v) {
        if (!v.sessions.includes(c.sessionNumber)) v.sessions.push(c.sessionNumber);
      } else variants.push({ text: c.text, sessions: [c.sessionNumber] });
    }
    out.push({
      key,
      cards,
      text: latest.text,
      keep,
      remove: fromCopies.filter((id) => id !== keep),
      sameName: named.filter((e) => !isFromCopy(e)).map((e) => e.id).sort((a, b) => a - b),
      variants,
      otherTexts: (textsPerName.get(key) ?? 1) - 1,
    });
  }
  const first = (g: MergeGroup): number => Math.min(...g.cards.map((c) => c.sessionNumber));
  return out.sort((a, b) => a.key.localeCompare(b.key) || first(a) - first(b));
}

/**
 * The npcs list (and renamed links) of one session after the merge: every
 * card of a group points at its entry and carries the entry's text. A card
 * whose name changes moves its links with it (as a rename does).
 * Returns only the keys that change.
 */
export function mergedSessionData(data: Raw, groups: { cards: MergeCard[]; text: NpcText; id: number }[], sessionId: number): Raw {
  const npcs = Array.isArray(data.npcs) ? [...data.npcs] : [];
  const renames: { from: string; to: string; id: number }[] = [];
  let changed = false;
  for (const g of groups) {
    for (const c of g.cards) {
      if (c.sessionId !== sessionId) continue;
      const card = npcs[c.index];
      if (!isObject(card)) continue;
      const next = { ...card, stashId: g.id, name: g.text.name, role: g.text.role, description: g.text.description };
      if (str(card.name).trim() && str(card.name).trim() !== g.text.name) renames.push({ from: str(card.name), to: g.text.name, id: g.id });
      if (JSON.stringify(next) !== JSON.stringify(card)) {
        npcs[c.index] = next;
        changed = true;
      }
    }
  }
  let out: Raw = changed ? { npcs } : {};
  for (const r of renames) {
    const links = renameNpcInSession({ ...data, ...out }, r.id, r.from, r.to);
    delete links.npcs;
    out = { ...out, ...links };
  }
  return out;
}
