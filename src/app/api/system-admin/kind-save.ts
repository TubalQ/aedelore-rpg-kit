import { NextResponse } from "next/server";
import { z } from "zod";
import { getKind, setKind } from "@/lib/db/queries/system-data";
import { getBookPageSlugs } from "@/lib/db/queries/wiki";
import { CREATURES_KIND, KIND_WRITE_SCHEMAS, bonusSaveProblems, creatureWikiBook, crossRefErrors, saveIssueLines } from "@/lib/schemas/system-data";
import { HttpError, requireSessionUser } from "@/lib/api/route-helpers";
import { apiErrorBody } from "@/lib/api/error-codes";
import { ruleNameUses } from "@/lib/db/queries/rule-name-uses";
import { removedNames } from "@/lib/system-admin/removed-names";

// A save of one kind of the rules data, shared by PUT /api/system-admin/[kind]
// and the restore of an earlier version (POST .../[kind]/restore): a restore
// is a save of old data, with the same checks and the same history row.

/**
 * The admin signed in in the browser (401, 403 otherwise). An MCP token is
 * never admin, and the rules' history and restore take only the session.
 */
export async function requireRulesAdmin(): Promise<string> {
  const user = await requireSessionUser();
  if (!user.isAdmin) throw new HttpError(403, "Forbidden");
  return user.id;
}

/** Whether the kind is one an admin saves (404 for any other name). */
export function writableKind(kind: string): boolean {
  return Object.hasOwn(KIND_WRITE_SCHEMAS, kind);
}

const potionClassesDef = z.object({
  potions: z.array(z.object({ name: z.string(), classStart: z.array(z.object({ class: z.string() })).optional(), onlyClasses: z.array(z.string()).optional() })),
});

/** The classes the live potions start or are only for, each with the potion that names it. */
function potionClassUses(potions: unknown): { name: string; by: string }[] {
  const parsed = potionClassesDef.safeParse(potions);
  if (!parsed.success) return [];
  return parsed.data.potions.flatMap((p) => {
    const names = new Set([...(p.classStart ?? []).map((c) => c.class), ...(p.onlyClasses ?? [])]);
    return [...names].map((name) => ({ name, by: `potion "${p.name}"` }));
  });
}

async function creaturePagesOf(data: unknown): Promise<string[] | null> {
  const book = creatureWikiBook(data);
  return book ? getBookPageSlugs(book) : null;
}

/**
 * Checks `data` as the kind's new value and saves it: the kind's write
 * schema, the cross-references to the other kinds (400 with the problems),
 * names that characters, stash entries or sessions still use (409
 * rulesNamesInUse), and, when the editor says which version it loaded, that
 * no one has saved the kind since (409 systemDataChanged, from setKind). The
 * answer is `{ ok, warnings, updatedAt }`, updatedAt being the saved
 * version's for the editor's next save.
 */
export async function saveKind(kind: string, data: unknown, userId: string, expectedUpdatedAt?: string | null): Promise<NextResponse> {
  const schema = Object.hasOwn(KIND_WRITE_SCHEMAS, kind) ? KIND_WRITE_SCHEMAS[kind] : undefined;
  if (!schema) return NextResponse.json({ error: "Unknown kind" }, { status: 404 });

  // A bonus naming no stat, or one that is not a whole number, counts for
  // nothing on the sheet: refused with a coded error that names the line,
  // before the schema, which would refuse a fraction without saying where.
  const attributes = await getKind("attributes");
  const attr = attributes as { attributeNames?: string[]; skillNames?: string[] } | null;
  const bonusProblems = bonusSaveProblems(kind, data, { attributeNames: attr?.attributeNames ?? [], skillNames: attr?.skillNames ?? [] });
  if (bonusProblems.length > 0) {
    const [first] = bonusProblems;
    return NextResponse.json(
      { ...apiErrorBody(first.code, first.params), details: bonusProblems.map((p) => apiErrorBody(p.code, p.params).error) },
      { status: 400 },
    );
  }

  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: saveIssueLines(parsed.error) },
      { status: 400 },
    );
  }

  // Cross-reference checks against the other kinds' current data.
  const [weaponsData, classesData, armorData, racesData, spellsData, potionsData] = await Promise.all([
    getKind("weapons"),
    getKind("classes"),
    getKind("armor"),
    getKind("races"),
    getKind("spells"),
    getKind("potions"),
  ]);
  // What races and classes start with, and which classes have spells.
  type Se = { weapon?: string; shield?: string; armor?: Record<string, string> };
  const usedBy = { weapons: [] as { name: string; by: string }[], armor: [] as { name: string; by: string }[], shields: [] as { name: string; by: string }[], bodyParts: [] as { name: string; by: string }[], spellClasses: Object.keys((spellsData as object | null) ?? {}), potionClasses: potionClassUses(potionsData) };
  for (const [kindName, src] of [["race", racesData], ["class", classesData]] as const) {
    for (const [name, entry] of Object.entries((src as { data?: Record<string, { startingEquipment?: Se }> } | null)?.data ?? {})) {
      const se = entry.startingEquipment ?? {};
      const by = `${kindName} "${name}"`;
      if (se.weapon) usedBy.weapons.push({ name: se.weapon, by });
      if (se.shield) usedBy.shields.push({ name: se.shield, by });
      for (const [slot, armorName] of Object.entries(se.armor ?? {})) {
        usedBy.armor.push({ name: armorName, by });
        usedBy.bodyParts.push({ name: slot, by });
      }
    }
  }
  const ar = armorData as { armor?: { name: string }[]; shields?: { name: string }[]; bodyParts?: string[] } | null;
  // The Void corruption stages as live now: a character's step is a position in them.
  const savedVoid = kind === "voidCorruption" ? ((await getKind("voidCorruption")) as { stages?: { name?: string }[] } | null) : null;
  const refs = {
    savedVoidStages: savedVoid ? (savedVoid.stages ?? []).map((s) => s.name ?? "") : undefined,
    attributeNames: attr?.attributeNames ?? [],
    skillNames: attr?.skillNames ?? [],
    weaponNames: ((weaponsData as { weapons?: { name: string }[] })?.weapons ?? []).map((w) => w.name),
    classNames: (classesData as { names?: string[] })?.names ?? [],
    shieldNames: (ar?.shields ?? []).map((s) => s.name),
    armorNames: (ar?.armor ?? []).map((a) => a.name),
    bodyParts: ar?.bodyParts ?? [],
    usedBy,
    // A creature's slug names its bestiary page; checked only for that kind.
    creaturePages: kind === CREATURES_KIND ? await creaturePagesOf(parsed.data) : undefined,
  };
  const { errors, warnings } = crossRefErrors(kind, parsed.data, refs);
  if (errors.length > 0) {
    return NextResponse.json({ error: "Validation failed", details: errors }, { status: 400 });
  }

  // Characters, stash entries and sessions keep races, classes,
  // religions, spells, weapons, armor, shields, body parts, sorts of worn
  // equipment, attributes, skills and transform forms by name, so a save that
  // renames or removes one they still use would cut them loose in every
  // group. It is refused, with the names and how many use each.
  const inUse = await ruleNameUses(removedNames(kind, await getKind(kind), parsed.data));
  if (inUse.length > 0) {
    const names = inUse.map((u) => `"${u.name}" (${u.characters}/${u.stashEntries}/${u.sessions})`).join(", ");
    return NextResponse.json({ ...apiErrorBody("rulesNamesInUse", { names }), details: inUse }, { status: 409 });
  }

  // The value this replaces is kept in system_data_history, with who saved.
  const updatedAt = await setKind(kind, parsed.data, userId, expectedUpdatedAt);
  return NextResponse.json({ ok: true, warnings, updatedAt });
}
