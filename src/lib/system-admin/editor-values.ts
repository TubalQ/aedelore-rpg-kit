// Values the game system editor builds or reads: blank rows for a field list,
// the names of a list's rows, the option sources and the message of a failed save.

import { ApiError } from "@/lib/api/client";
import { isApiErrorCode } from "@/lib/api/error-codes";
import { errorMessage } from "@/lib/api/error-message";
import type { Field } from "./spec-types";
import { positionsChanged } from "./named-rows";

/** A new row for a tab's list: every field at its empty value, objects filled in field by field. */
export function blankEntry(fields: Field[]): Record<string, unknown> {
  const e: Record<string, unknown> = {};
  for (const f of fields) {
    if (f.type === "number") e[f.key] = 0;
    else if (f.type === "checkbox") e[f.key] = false;
    else if (f.type === "bonuses") e[f.key] = f.lines ? [] : { bonuses: [], notes: [] };
    else if (f.type === "objectlist" || f.type === "stringlist" || f.type === "numberlist") e[f.key] = [];
    else if (f.type === "object") e[f.key] = blankEntry(f.fields);
    else e[f.key] = "";
  }
  return e;
}

/** A new item in an object list field: an object field starts empty, a bonus list as "". */
export function blankListItem(fields: Field[]): Record<string, unknown> {
  return Object.fromEntries(
    fields.map((f) => [
      f.key,
      f.type === "number"
        ? 0
        : f.type === "checkbox"
          ? false
          : f.type === "objectlist" || f.type === "stringlist" || f.type === "numberlist"
            ? []
            : f.type === "object"
              ? {}
              : "",
    ]),
  );
}

/** The `name` of each row in a list; anything other than a list has none. */
export function rowNames(list: unknown): string[] {
  return Array.isArray(list) ? list.map((r) => String((r as Record<string, unknown> | null)?.name ?? "")) : [];
}

/** Whether the rows stand in another order or number than the saved list under `arrayKey`. */
export function orderChanged(saved: unknown, arrayKey: string, rows: unknown[]): boolean {
  const savedRows = saved && typeof saved === "object" ? (saved as Record<string, unknown>)[arrayKey] : undefined;
  return Array.isArray(savedRows) && positionsChanged(rowNames(savedRows), rowNames(rows));
}

/** What a select field of the given source can pick from. */
export interface SourceLists {
  attributes: string[];
  weapons: string[];
  bodyparts: string[];
  classes: string[];
}

/** The option sources out of the attributes, weapons, armor and classes kinds as the API returns them. */
export function optionSourcesFrom(attributes: unknown, weapons: unknown, armor: unknown, classes?: unknown): SourceLists {
  const a = attributes as { attributeNames?: string[]; skillNames?: string[] } | null | undefined;
  const w = weapons as { weapons?: { name: string }[] } | undefined;
  const ar = armor as { bodyParts?: string[] } | undefined;
  const cl = classes as { names?: string[] } | null | undefined;
  return {
    attributes: [...(a?.attributeNames ?? []), ...(a?.skillNames ?? [])],
    weapons: (w?.weapons ?? []).map((x) => x.name),
    bodyparts: ar?.bodyParts ?? [],
    classes: cl?.names ?? [],
  };
}

/**
 * The message a failed save shows: a coded error in the reader's language,
 * the validation details one per line, else the error's own.
 */
export function saveErrorMessage(e: unknown): string {
  if (e instanceof ApiError && isApiErrorCode(e.data.code)) return errorMessage(e);
  return e instanceof ApiError && Array.isArray(e.data.details)
    ? (e.data.details as string[]).join("\n")
    : e instanceof Error
      ? e.message
      : "Save failed";
}
