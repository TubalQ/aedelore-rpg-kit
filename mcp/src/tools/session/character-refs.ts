import type { CampaignCharacterRef } from "./pick-character.js";

// Who a session record is shared with (visibleTo) or handed to (givenTo) is
// keyed on the character's id in the app: next to the names it keeps
// visibleToRefs/givenToRefs, the id each name stands for. The AI still names
// characters. When a tool sets one of the name fields from the AI's input, a
// name that stays in the list keeps its id: the AI read
// the list with the current names, so a name it sends back is the character
// it was shown, also when that one is in the trash and a new character has
// taken the name. Only a name that is new in the list has no id, and the app
// looks it up among the campaign's live characters when the session is saved.

const REFS_OF = { visibleTo: "visibleToRefs", givenTo: "givenToRefs" } as const;

/** The character names in a visibleTo or givenTo value ("all" and "dm" never have an id). */
function namesIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((n): n is string => typeof n === "string");
  return typeof value === "string" ? [value] : [];
}

function isRef(value: unknown): value is CampaignCharacterRef {
  if (typeof value !== "object" || value === null) return false;
  const r = value as Record<string, unknown>;
  return typeof r.id === "number" && typeof r.name === "string";
}

/** Object.assign for update_* patches: a name field the patch sets keeps the ids of the names that stay in it. */
export function assignPatch(record: Record<string, unknown>, patch: Record<string, unknown>): void {
  const before = Object.fromEntries(Object.values(REFS_OF).map((refs) => [refs, record[refs]]));
  Object.assign(record, patch);
  for (const [names, refs] of Object.entries(REFS_OF)) {
    if (!(names in patch)) continue;
    const kept = namesIn(patch[names]);
    const old = Array.isArray(before[refs]) ? before[refs].filter(isRef) : [];
    record[refs] = old.filter((r) => kept.includes(r.name));
  }
}

/** Hands a record to exactly this character: its name, and its id. */
export function setGivenTo(record: Record<string, unknown>, character: CampaignCharacterRef): void {
  record.givenTo = [character.name];
  record.givenToRefs = [{ id: character.id, name: character.name }];
}
