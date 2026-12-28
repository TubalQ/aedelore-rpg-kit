import { deepEqual } from "@/lib/domain/character-patch";

// ---------------------------------------------------------------------------
// Merging a session save against what it was based on
//
// The editor and the MCP both save whole lists per data key (all npcs, all
// encounters ...) from their own copy of the session. Two writers on the same
// list used to overwrite each other: the last save won and the other change
// was gone without a word.
//
// A save now carries `base`: each changed key as it was when the writer started
// changing it. Against the stored value:
//  - unchanged since base: the save's value is written as it is;
//  - changed: a three-way merge. Per list element (and per field of an element
//    both sides changed) the side that changed it wins. New elements from both
//    sides are kept;
//  - the same field changed on both sides, or one side removed elements while
//    the other changed the list: not written. The key is reported as a
//    conflict, so the writer shows the stored value and says so.
// A key without a base is written as before (callers that send none).
//
// List elements have no ids, so they are matched by position. A removal shifts
// positions; merging fields of two elements that only share an index would mix
// two different things. So fields are merged only inside an element that is
// still the same thing on both sides: it has a name (or title), and neither
// side changed more than one name in the list (one rename, not a shift). An
// element that keeps its stash entry (stashId) is the same thing under a new
// name: a rename of the entry renames every copy of it in the list at once.
// ---------------------------------------------------------------------------

type Rec = Record<string, unknown>;

const CONFLICT = Symbol("conflict");
type Merged = unknown | typeof CONFLICT;

const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);

/** What makes a list element recognisable: its name, or title for read-alouds. */
function identity(v: unknown): string | undefined {
  if (!isRec(v)) return undefined;
  if (typeof v.name === "string") return v.name;
  if (typeof v.title === "string") return v.title;
  return undefined;
}

/** Whether both are copies of the same stash entry. */
function sameEntry(a: unknown, b: unknown): boolean {
  return isRec(a) && isRec(b) && typeof a.stashId === "number" && a.stashId === b.stashId;
}

/** How many of the base's elements carry another name, and another stash entry, on this side. */
function renamedCount(base: unknown[], side: unknown[]): number {
  let count = 0;
  for (let i = 0; i < base.length; i++) if (identity(base[i]) !== identity(side[i]) && !sameEntry(base[i], side[i])) count++;
  return count;
}

function mergeFields(base: Rec, stored: Rec, saved: Rec): Merged {
  const out: Rec = {};
  for (const key of new Set([...Object.keys(base), ...Object.keys(stored), ...Object.keys(saved)])) {
    const m = merge3(base[key], stored[key], saved[key]);
    if (m === CONFLICT) return CONFLICT;
    if (m !== undefined) out[key] = m;
  }
  return out;
}

function mergeList(base: unknown[], stored: unknown[], saved: unknown[]): Merged {
  const n = base.length;
  // A side that removed elements while the other changed the list.
  if (stored.length < n || saved.length < n) return CONFLICT;
  const sameThings = renamedCount(base, stored) <= 1 && renamedCount(base, saved) <= 1;
  const out: unknown[] = [];
  for (let i = 0; i < n; i++) {
    if (deepEqual(stored[i], base[i])) out.push(saved[i]);
    else if (deepEqual(saved[i], base[i]) || deepEqual(stored[i], saved[i])) out.push(stored[i]);
    else if (sameThings && identity(base[i]) !== undefined && isRec(base[i]) && isRec(stored[i]) && isRec(saved[i])) {
      const m = mergeFields(base[i] as Rec, stored[i] as Rec, saved[i] as Rec);
      if (m === CONFLICT) return CONFLICT;
      out.push(m);
    } else return CONFLICT;
  }
  // Added on either side. The same element added on both (a save retried after
  // its answer was lost) is kept once.
  const storedTail = stored.slice(n);
  out.push(...storedTail);
  const unmatched = [...storedTail];
  for (const el of saved.slice(n)) {
    const twin = unmatched.findIndex((s) => deepEqual(s, el));
    if (twin >= 0) unmatched.splice(twin, 1);
    else out.push(el);
  }
  return out;
}

function merge3(base: unknown, stored: unknown, saved: unknown): Merged {
  if (deepEqual(stored, base)) return saved;
  if (deepEqual(saved, base) || deepEqual(stored, saved)) return stored;
  if (Array.isArray(base) && Array.isArray(stored) && Array.isArray(saved)) return mergeList(base, stored, saved);
  if (isRec(base) && isRec(stored) && isRec(saved)) return mergeFields(base, stored, saved);
  return CONFLICT;
}

export interface SessionMergeResult {
  /** What to write: the save's keys, merged where the stored value had moved on. */
  patch: Rec;
  /** Keys not written: changed on both sides in a way that cannot be combined. */
  conflicts: string[];
  /** Keys written with someone else's change combined in (not what was sent). */
  merged: string[];
}

/**
 * @param stored the session data as a reader sees it now (parsed, with stash content)
 * @param patch  the keys the save changes
 * @param base   those keys as the writer saw them before changing them
 * @param tried  keys a failed save already tried to write: if that save did land
 *               (only its answer was lost), the stored value is the writer's own
 */
export function mergeSessionAgainstBase(stored: Rec, patch: Rec, base: Rec, tried: Rec = {}): SessionMergeResult {
  const out: Rec = {};
  const conflicts: string[] = [];
  const merged: string[] = [];
  for (const [key, saved] of Object.entries(patch)) {
    if (!(key in base) || deepEqual(stored[key], base[key]) || (key in tried && deepEqual(stored[key], tried[key]))) {
      out[key] = saved;
      continue;
    }
    const m = merge3(base[key], stored[key], saved);
    if (m === CONFLICT) {
      conflicts.push(key);
      continue;
    }
    out[key] = m;
    if (!deepEqual(m, saved)) merged.push(key);
  }
  return { patch: out, conflicts, merged };
}

// ---------------------------------------------------------------------------
// The editor's bases: for each data key changed and not yet saved, its value
// when the change began.
// ---------------------------------------------------------------------------

/** Records the base of every key the change touches for the first time, from the data before it. */
export function withSessionBase(base: Rec, before: Rec, patch: Rec): Rec {
  let next = base;
  for (const key of Object.keys(patch)) {
    if (key in next) continue;
    if (next === base) next = { ...base };
    next[key] = before[key];
  }
  return next;
}

/** The part of `source` a save of `patch` concerns. */
export function pickKeys(source: Rec, patch: Rec): Rec {
  return Object.fromEntries(Object.keys(patch).filter((k) => k in source).map((k) => [k, source[k]]));
}

/**
 * The bases after a save of `patch` answered with the stored `saved` data.
 *  - a key not changed again needs none: the editor takes the stored value;
 *  - changed again, written as sent: the stored value is the new base;
 *  - changed again, written merged: the editor's copy still lacks the other
 *    side's change, so the base is what was sent and the next save merges again;
 *  - changed again after a conflict: the old base stays, so a change made on
 *    the rejected state is rejected too instead of overwriting the other side.
 */
export function sessionBaseAfterSave(
  base: Rec,
  patch: Rec,
  saved: Rec,
  touched: ReadonlySet<string>,
  conflicts: readonly string[],
  merged: readonly string[],
): Rec {
  const next: Rec = { ...base };
  for (const key of Object.keys(patch)) {
    if (!touched.has(key)) delete next[key];
    else if (conflicts.includes(key)) continue;
    else if (merged.includes(key)) next[key] = patch[key];
    else next[key] = saved[key];
  }
  return next;
}
