import type { CharacterData } from "@/lib/schemas/character";
import { CAPPED_BY, ENTRY_BOUNDS, KEPT_TOGETHER, NUMBER_MIN, PER_KEY_MAPS } from "@/lib/schemas/character-policy";

// The per-key maps (the key policy's PER_KEY_MAPS: attributes, skills and
// potions) are merged per entry by the server: attributes and skills are
// sent with only the stats changed, potions as the whole map. Locally, and
// when two quick edits are combined before saving, the maps merge key by key
// too: otherwise the second edit's map would replace the first's and drop its
// entry.

export function mergeCharacterPatch(older: Partial<CharacterData>, newer: Partial<CharacterData>): Partial<CharacterData> {
  const merged: Partial<CharacterData> = { ...older, ...newer };
  for (const key of PER_KEY_MAPS) {
    if (older[key] && newer[key]) merged[key] = { ...older[key], ...newer[key] };
  }
  return merged;
}

/** The patch without one key, null when it held nothing else (the autosave drops a refused key). */
export function withoutCharacterKey(patch: Partial<CharacterData>, key: string): Partial<CharacterData> | null {
  const rest: Partial<CharacterData> = { ...patch };
  delete rest[key as keyof CharacterData];
  return Object.keys(rest).length > 0 ? rest : null;
}

/** The sheet's data with a change applied (per-key maps merged per entry). */
export function applyCharacterPatch(data: CharacterData, patch: Partial<CharacterData>): CharacterData {
  return { ...data, ...mergeCharacterPatch(data, patch) };
}

// ---------------------------------------------------------------------------
// Merging a save against what it was based on
//
// The sheet's copy of a character can be up to 30 s old, and others write the
// same keys meanwhile: the DM (damage, items handed out or taken back), the
// MCP. A save carries `base`: the value of each changed key as it was when the
// sheet started changing it. Against the stored value:
//  - unchanged since base: the save's value is written;
//  - changed, and a number (HP, arcana, gold ...): the save is applied as a
//    change on top of what is stored now (base 10, saved 11, stored 5 -> 6);
//    never below 0, and with the save's bounds (MergeBounds) held within the
//    rules' range for that key: Worthiness may stay negative, a
//    willpower above its max stops at the max, HP and arcana stop at their
//    max, a potion count stops at its potion's cap, and food (a set of
//    allowed values) that would land on a value the rules do not allow is a
//    conflict;
//  - changed, and anything else (a list): not written; the key is reported as
//    a conflict, so the sheet shows the stored value and says so.
// A key without a base is written as before (callers that send none).
// A retry also carries `tried`: what a failed save of the same keys sent. That
// save may have landed with only its answer lost; a stored value equal to it is
// the sheet's own, so the retry is written as it is (no number counted twice,
// no list reported as a conflict with itself).
// ---------------------------------------------------------------------------

type Rec = Record<string, unknown>;

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bArr = b as unknown[];
    return a.length === bArr.length && a.every((x, i) => deepEqual(x, bArr[i]));
  }
  const ao = a as Rec;
  const bo = b as Rec;
  // undefined members count as missing (JSON drops them).
  const keys = new Set([...Object.keys(ao), ...Object.keys(bo)].filter((k) => ao[k] !== undefined || bo[k] !== undefined));
  return [...keys].every((k) => deepEqual(ao[k], bo[k]));
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * What the rules allow the numbers merged as a change: a range per key
 * (min may be negative), or a set of allowed values, and the cap of each entry
 * of a per-key map that has one (potions: by potion id). Built from the live
 * game data by mergeBounds in domain/rules.ts.
 */
export interface MergeBounds {
  readonly ranges: Readonly<Record<string, { readonly min: number; readonly max: number }>>;
  readonly allowed: Readonly<Record<string, readonly number[]>>;
  readonly entries?: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

/** What a merged number must keep: a range, or a set of allowed values. */
type Limit = { min: number; max: number } | { values: readonly number[] };

/**
 * What the merged `key` must keep. `merged` is what the merge writes so far:
 * the maxes are merged before the values they cap (mergeEachKey), so a max
 * this save changes is read as it will be written; one it does not write, or
 * that conflicted, as stored. 0 or none is no max yet.
 */
function limitOf(key: string, stored: Rec, merged: Rec, bounds: MergeBounds | undefined): Limit {
  const values = bounds?.allowed[key];
  if (values) return { values };
  const range = bounds?.ranges[key] ?? { min: NUMBER_MIN[key] ?? 0, max: Number.POSITIVE_INFINITY };
  const min = range.min;
  let max = range.max;
  const capKey = CAPPED_BY[key];
  if (capKey) {
    const cap = capKey in merged ? merged[capKey] : stored[capKey];
    if (isNum(cap) && cap > 0) max = Math.min(max, cap);
  }
  return { min, max };
}

/**
 * What a merged entry `id` of the per-key map `key` must keep: the policy's
 * entry bounds, and for an entry with a cap (a potion's) that cap. A count
 * already above a cap lowered since may stay or fall, never rise.
 */
function entryLimit(key: string, id: string, storedEntry: unknown, bounds: MergeBounds | undefined): Limit {
  const entry = ENTRY_BOUNDS[key] ?? { min: 0 };
  let max = entry.max ?? Number.POSITIVE_INFINITY;
  const cap = entry.cap ? bounds?.entries?.[key]?.[id] : undefined;
  if (cap !== undefined) max = Math.min(max, Math.max(cap, isNum(storedEntry) ? storedEntry : 0));
  return { min: entry.min, max };
}

/** The patch's keys with each max before the value it caps (limitOf reads the merged max). */
function capsFirst(patch: Rec): [string, unknown][] {
  const caps = new Set(Object.values(CAPPED_BY));
  const entries = Object.entries(patch);
  return [...entries.filter(([k]) => caps.has(k)), ...entries.filter(([k]) => !caps.has(k))];
}

function mergeNumber(stored: unknown, saved: unknown, base: unknown, limit: Limit = { min: 0, max: Number.POSITIVE_INFINITY }): unknown {
  if (deepEqual(stored, base)) return saved;
  if (!isNum(stored) || !isNum(saved) || !isNum(base)) return undefined;
  const sum = stored + (saved - base);
  // A value the rules do not allow is no number to land between: a conflict.
  if ("values" in limit) return limit.values.includes(sum) ? sum : undefined;
  return Math.min(limit.max, Math.max(limit.min, sum));
}

// Keys a single change spans (the key policy's KEPT_TOGETHER): if one of them
// conflicts, none of them is written, or a quest item would end up in both
// lists (or neither), a thing in the pack and in a slot, or the character
// would have a form's HP without the form.

export function mergeAgainstBase(stored: Rec, patch: Rec, base: Rec, tried: Rec = {}, bounds?: MergeBounds): { patch: Rec; conflicts: string[] } {
  const merged = mergeEachKey(stored, patch, base, tried, bounds);
  for (const { keys: group, when } of KEPT_TOGETHER) {
    if (when !== undefined && !(when in patch)) continue;
    if (!group.some((k) => merged.conflicts.includes(k))) continue;
    for (const k of group) {
      if (!(k in patch)) continue;
      delete merged.patch[k];
      if (!merged.conflicts.includes(k)) merged.conflicts.push(k);
    }
  }
  return merged;
}

function mergeEachKey(stored: Rec, patch: Rec, base: Rec, tried: Rec, bounds: MergeBounds | undefined): { patch: Rec; conflicts: string[] } {
  const out: Rec = {};
  const conflicts: string[] = [];
  for (const [key, saved] of capsFirst(patch)) {
    if (!(key in base)) {
      out[key] = saved;
      continue;
    }
    if (isPerKeyMap(key) && saved && typeof saved === "object") {
      const savedMap = saved as Record<string, unknown>;
      const baseMap = (base[key] && typeof base[key] === "object" ? base[key] : {}) as Record<string, unknown>;
      const storedMap = (stored[key] && typeof stored[key] === "object" ? stored[key] : {}) as Record<string, unknown>;
      const triedMap = asRec(tried[key]);
      const merged: Rec = {};
      for (const [stat, value] of Object.entries(savedMap)) {
        if (!(stat in baseMap) || (stat in triedMap && deepEqual(storedMap[stat] ?? 0, triedMap[stat]))) {
          merged[stat] = value;
          continue;
        }
        const m = mergeNumber(storedMap[stat] ?? 0, value, baseMap[stat], entryLimit(key, stat, storedMap[stat], bounds));
        if (m !== undefined) merged[stat] = m;
      }
      out[key] = merged;
      continue;
    }
    const own = key in tried && deepEqual(stored[key], tried[key]);
    const m = own || deepEqual(stored[key], base[key]) ? saved : mergeNumber(stored[key], saved, base[key], limitOf(key, stored, out, bounds));
    if (m === undefined) conflicts.push(key);
    else out[key] = m;
  }
  return { patch: out, conflicts };
}

// ---------------------------------------------------------------------------
// The sheet's bases: for each key changed and not yet saved, its value when the
// change began. For the per-key maps, per entry.
// ---------------------------------------------------------------------------

export type SaveBase = Rec;

function isPerKeyMap(key: string): boolean {
  return PER_KEY_MAPS.some((map) => map === key);
}
const asRec = (v: unknown): Rec => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {});

/** Records the base of every key (stat) the change touches for the first time, from the data before it. */
export function withBase(base: SaveBase, before: Rec, patch: Rec): SaveBase {
  const next: SaveBase = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (isPerKeyMap(key)) {
      const known: Rec = { ...asRec(next[key]) };
      const beforeMap = asRec(before[key]);
      for (const stat of Object.keys(asRec(value))) if (!(stat in known)) known[stat] = beforeMap[stat] ?? 0;
      next[key] = known;
    } else if (!(key in next)) {
      next[key] = before[key];
    }
  }
  return next;
}

/** What to send as `tried` with a save of `patch`: what failed saves sent for its keys. */
export function triedFor(tried: Rec, patch: Rec): Rec {
  return Object.fromEntries(Object.keys(patch).filter((k) => k in tried).map((k) => [k, tried[k]]));
}

/** `tried` after a save of `patch` failed: its values, per entry for the per-key maps. */
export function triedAfterFailure(tried: Rec, patch: Rec): Rec {
  return mergeCharacterPatch(tried, patch);
}

/** `tried` after a save of `patch` landed: its keys are settled. */
export function triedAfterSave(tried: Rec, patch: Rec): Rec {
  return Object.fromEntries(Object.entries(tried).filter(([k]) => !(k in patch)));
}

/** The base to send with a save of `patch`. */
export function baseFor(base: SaveBase, patch: Rec): Rec {
  const out: Rec = {};
  for (const [key, value] of Object.entries(patch)) {
    if (!(key in base)) continue;
    if (isPerKeyMap(key)) {
      const known = asRec(base[key]);
      out[key] = Object.fromEntries(Object.keys(asRec(value)).filter((s) => s in known).map((s) => [s, known[s]]));
    } else {
      out[key] = base[key];
    }
  }
  return out;
}

/**
 * The bases after a save of `patch` answered with `saved`. A key not changed
 * again needs none: the sheet takes the stored value. A conflicted key changed
 * again keeps its old base, so a change made on the rejected state is rejected
 * too instead of overwriting what someone else wrote.
 *
 * A key changed again while the save ran gets a base that matches the sheet's
 * value, which still builds on what it sent: a number (and a stat) takes the
 * value sent, so only the change made since is applied on top of what is
 * stored. The saved value would be wrong when the server merged the number
 * (stale sheet at 10, stored 16: "+1" sent as 11 lands as 16, and a second
 * "+1" made meanwhile, 12 on the sheet, must not be read as 16 -> 12). Any
 * other key takes the saved value: it is written as sent or not at all, and
 * the server's form of it is what the next save is compared with.
 */
export function baseAfterSave(base: SaveBase, patch: Rec, saved: Rec, touched: ReadonlySet<string>, conflicts: readonly string[]): SaveBase {
  const next: SaveBase = { ...base };
  for (const key of Object.keys(patch)) {
    if (!touched.has(key)) {
      delete next[key];
    } else if (conflicts.includes(key)) {
      // keep the old base
    } else if (isPerKeyMap(key)) {
      const sentMap = asRec(patch[key]);
      const savedMap = asRec(saved[key]);
      next[key] = { ...asRec(next[key]), ...Object.fromEntries(Object.keys(sentMap).map((s) => [s, sentBase(sentMap[s], savedMap[s] ?? 0)])) };
    } else {
      next[key] = sentBase(patch[key], saved[key]);
    }
  }
  return next;
}

/** A sent number is the base of the changes made on top of it; anything else is based on what was stored. */
const sentBase = (sent: unknown, saved: unknown): unknown => (isNum(sent) ? sent : saved);
