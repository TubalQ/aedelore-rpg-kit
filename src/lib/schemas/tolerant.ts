import { z } from "zod";

// ---------------------------------------------------------------------------
// Tolerant read schemas for stored JSONB.
//
// characters.data and game_sessions.data are parsed on EVERY read. One bad
// stored value (a number where a string is expected, a free-text enum value
// from an older writer, a null) must never make the parse throw, because a
// throw 500s the whole read path, and for sessions the whole campaign list.
// Every leaf here degrades to its default instead, and arrays drop only the
// element that is not an object. Writes are checked against the strict form
// of the same schemas (writeSchema, sanitizeDataPatch): a value the read
// would turn into its fallback is refused instead of stored, and what does
// get stored is in the shape a later read returns.
// ---------------------------------------------------------------------------

/**
 * The write forms of tolerant schemas whose read is a transform (a list read
 * element by element, a list of names or refs), which writeSchema cannot see
 * into. Every other write form is derived from the read schema itself.
 */
const writeForms = new WeakMap<z.core.$ZodType, () => z.core.$ZodType>();

function withWriteForm<T extends z.core.$ZodType>(read: T, write: () => z.core.$ZodType): T {
  writeForms.set(read, write);
  return read;
}

/** String; numbers/booleans are stringified, anything else becomes `fallback`. */
export function tolerantStr(fallback = "") {
  return z
    .union([z.string(), z.number().transform(String), z.boolean().transform(String)])
    .catch(fallback);
}

/** Nullable string (day/time style); numbers are stringified. */
export const tolerantStrNullable = z
  .union([z.null(), z.string(), z.number().transform(String)])
  .catch(null);

/** Boolean; accepts the strings "true"/"false", anything else becomes `fallback`. */
export function tolerantBool(fallback = false) {
  return z
    .union([z.boolean(), z.enum(["true", "false"]).transform((v) => v === "true")])
    .catch(fallback);
}

export const tolerantInt = z.coerce.number().int().catch(0);

/** Reference to a campaign stash entry (campaign_items.id); anything invalid reads as none. */
export const tolerantStashId = z.number().int().positive().nullable().catch(null);
export const tolerantNum = z.coerce.number().catch(0);

/** "all" | "dm" | character names (see visibleToRefs in session.ts). Anything else becomes `fallback`. */
export function tolerantVisibleTo(fallback: string) {
  return z.union([z.string(), z.array(z.string())]).catch(fallback);
}

/**
 * Names in a list, trimmed, without blanks or duplicates. A single string is
 * a one-name list ("" is none): older rows stored `givenTo` as one name.
 */
export function toNameList(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
  const names: string[] = [];
  for (const v of raw) {
    if (typeof v !== "string") continue;
    const name = v.trim();
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

// optional(): a row without the key reads as nobody (a bare unknown() with a
// transform is a required key in Zod 4). A write sends one name or a list.
export const tolerantNameList = withWriteForm(z.unknown().optional().transform(toNameList), () =>
  z.union([z.string(), z.array(z.string())]).optional(),
);

/**
 * A character an entry is shared with or handed to: `id` decides who
 * it is, `name` is the name in the entry's name list this id stands for.
 */
const CharacterRefSchema = z.object({ id: z.number().int().positive(), name: z.string() });
export type CharacterRef = z.infer<typeof CharacterRefSchema>;

/**
 * Character references in a list: an object with a positive integer id and a
 * name. Anything else is dropped, and an id only counts once.
 */
export function toCharacterRefs(value: unknown): CharacterRef[] {
  if (!Array.isArray(value)) return [];
  const refs: CharacterRef[] = [];
  for (const v of value) {
    const ref = CharacterRefSchema.safeParse(v);
    if (ref.success && !refs.some((r) => r.id === ref.data.id)) refs.push(ref.data);
  }
  return refs;
}

// optional(): rows from before ids (and from an older writer) have no key.
export const tolerantCharacterRefs = withWriteForm(z.unknown().optional().transform(toCharacterRefs), () =>
  z.array(CharacterRefSchema).optional(),
);

/**
 * A link to a place in the campaign stash: `id` is the place entry
 * (campaign_items.id), `name` the link's name this id stands for. The link
 * keeps its name next to it, and the id only counts while that name still
 * stands in the link: code that knows only names may have changed the name
 * and left the ref behind.
 */
const PlaceRefSchema = z.object({ id: z.number().int().positive(), name: z.string() });
export type PlaceRef = z.infer<typeof PlaceRefSchema>;

/** A place ref, or null for anything that is not an object with a positive integer id and a name. */
export function toPlaceRef(value: unknown): PlaceRef | null {
  const ref = PlaceRefSchema.safeParse(value);
  return ref.success ? ref.data : null;
}

// optional(): links stored before places had ids (and from an older writer) have no key.
// A write sends a ref, or null for none.
export const tolerantPlaceRef = withWriteForm(z.unknown().optional().transform(toPlaceRef), () =>
  PlaceRefSchema.nullable().optional(),
);

/** Enum value; an unknown stored value becomes `fallback`. */
export function tolerantEnum<const T extends readonly [string, ...string[]]>(
  values: T,
  fallback: T[number],
) {
  return z.enum(values).catch(fallback);
}

/**
 * Array whose elements are parsed one by one. An element that still fails
 * (not an object, or a required field missing) is dropped, so one bad element
 * never blanks the rest of the list. A non-array becomes [].
 */
export function tolerantArray<T extends z.ZodType>(element: T) {
  const read = z
    .array(z.unknown())
    .catch([])
    .transform((items) =>
      items.flatMap((item) => {
        const parsed = element.safeParse(item);
        return parsed.success ? [parsed.data as z.output<T>] : [];
      }),
    );
  // A write keeps every element it sends, each in its strict form.
  return withWriteForm(read, () => z.array(writeSchema(element)).optional());
}

// ---------------------------------------------------------------------------
// Write-side: a JSONB patch is checked against the strict form of the read
// schema, and stored in the shape the read schema gives it.
// ---------------------------------------------------------------------------

const derivedWriteForms = new WeakMap<z.core.$ZodType, z.core.$ZodType>();

/**
 * The write form of a read schema (rule 1: derived, never written twice):
 * the same shape with every `.catch()` taken away, so a value the read would
 * turn into its fallback, or a list element the read would drop, is an
 * error. A missing value is still fine, since the read gives it its default.
 * Conversions that keep the value (a number for a string field, "true" for a
 * boolean, "7" for a number) stay, as in the read.
 */
export function writeSchema(schema: z.core.$ZodType): z.core.$ZodType {
  const known = derivedWriteForms.get(schema);
  if (known) return known;
  const derived = deriveWriteForm(schema);
  derivedWriteForms.set(schema, derived);
  return derived;
}

function deriveWriteForm(s: z.core.$ZodType): z.core.$ZodType {
  const registered = writeForms.get(s);
  if (registered) return registered();
  if (s instanceof z.ZodCatch || s instanceof z.ZodDefault || s instanceof z.ZodOptional) {
    return z.optional(writeSchema(s.unwrap()));
  }
  if (s instanceof z.ZodNullable) return z.nullable(writeSchema(s.unwrap()));
  if (s instanceof z.ZodObject) {
    return z.object(Object.fromEntries(Object.entries(s.shape).map(([key, field]) => [key, writeSchema(field)])));
  }
  if (s instanceof z.ZodArray) return z.array(writeSchema(s.element));
  if (s instanceof z.ZodRecord) return z.record(s.keyType, writeSchema(s.valueType));
  if (s instanceof z.ZodUnion) return z.union(s.options.map(writeSchema));
  if (s instanceof z.ZodPipe) return z.pipe(writeSchema(s.in), writeSchema(s.out));
  // A leaf (string, number, enum, a transform): its checks are already strict.
  return s;
}

/** A value in a patch that its field's write form refuses, by its path from the patch's key ("npcs[2].status"). */
export type InvalidDataField = { field: string; message: string };

export type DataPatchResult =
  | { ok: true; patch: Record<string, unknown> }
  | { ok: false; unknownKeys: string[]; invalid: InvalidDataField[] };

function fieldPath(key: string, path: readonly PropertyKey[]): string {
  return path.reduce<string>((out, part) => (typeof part === "number" ? `${out}[${part}]` : `${out}.${String(part)}`), key);
}

/**
 * Every key must exist in `schema.shape` (unknown keys are refused, so stray
 * or legacy keys never reach storage), and every value must pass its field's
 * write form (writeSchema): a value the read would turn into a default is
 * refused, so a bad write never overwrites good data. What passes is stored
 * in the read's shape, exactly what a later read returns.
 */
export function sanitizeDataPatch(
  schema: z.ZodObject<z.ZodRawShape>,
  patch: Record<string, unknown>,
): DataPatchResult {
  const shape = schema.shape;
  const unknownKeys = Object.keys(patch).filter((k) => !Object.hasOwn(shape, k));
  if (unknownKeys.length > 0) return { ok: false, unknownKeys, invalid: [] };

  const out: Record<string, unknown> = {};
  const invalid: InvalidDataField[] = [];
  for (const [key, value] of Object.entries(patch)) {
    const checked = z.safeParse(writeSchema(shape[key]), value);
    if (!checked.success) {
      invalid.push(...checked.error.issues.map((issue) => ({ field: fieldPath(key, issue.path), message: issue.message })));
      continue;
    }
    out[key] = z.parse(shape[key], value);
  }
  return invalid.length > 0 ? { ok: false, unknownKeys: [], invalid } : { ok: true, patch: out };
}

/**
 * Values read like stored data: keys the schema does not know are dropped,
 * and each value takes the read's shape. For what a writer saw (a save's
 * base), which is compared with stored data, never for what it writes.
 */
export function readDataPatch(
  schema: z.ZodObject<z.ZodRawShape>,
  values: Record<string, unknown>,
): Record<string, unknown> {
  const shape = schema.shape;
  return Object.fromEntries(
    Object.entries(values)
      .filter(([key]) => Object.hasOwn(shape, key))
      .map(([key, value]) => [key, z.parse(shape[key], value)]),
  );
}
