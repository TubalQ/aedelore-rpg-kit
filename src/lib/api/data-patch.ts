import type { z } from "zod";
import { CodedHttpError } from "@/lib/api/http-error";
import { sanitizeDataPatch } from "@/lib/schemas/tolerant";

/**
 * A character's or session's data patch as it may be stored
 * (sanitizeDataPatch), else a 400 that stops the autosave from retrying:
 * unknown keys by name (unknownDataKeys, a page older than the schema), and a
 * value its field refuses as invalidDataField with the field's path, so
 * nothing in the request is saved.
 */
export function validDataPatch(
  schema: z.ZodObject<z.ZodRawShape>,
  data: Record<string, unknown>,
  what: "character" | "session",
): Record<string, unknown> {
  const result = sanitizeDataPatch(schema, data);
  if (result.ok) return result.patch;
  if (result.unknownKeys.length > 0) {
    throw new CodedHttpError(400, "unknownDataKeys", { what, keys: result.unknownKeys.join(", ") }, { unknownKeys: result.unknownKeys });
  }
  const [first] = result.invalid;
  throw new CodedHttpError(400, "invalidDataField", { field: first.field, problem: first.message });
}
