import { db } from "@/lib/db/client";
import { uiText } from "@/lib/db/schema";
import { eq, sql } from "drizzle-orm";
import { cache } from "react";
import type { UiTextOverrides } from "@/lib/i18n/overrides";
import { loggableError } from "@/lib/db/loggable-error";

/**
 * The admin-editable per-locale UI-text overrides (singleton row id = 1), as
 * stored. A read that fails throws: the admin editor saves the whole set it
 * was handed, so an empty set from a failed read would wipe every override.
 */
export async function getUiTextStrict(): Promise<UiTextOverrides> {
  const [row] = await db.select().from(uiText).where(eq(uiText.id, 1)).limit(1);
  return (row?.data as UiTextOverrides) ?? {};
}

/**
 * The overrides for rendering, layered over the code translation dictionaries
 * by translate(). Request-memoized. A read that fails is logged and gives no
 * overrides, so the layout never crashes on it; the admin editor uses
 * getUiTextStrict.
 */
export const getUiText = cache(async (): Promise<UiTextOverrides> => {
  try {
    return await getUiTextStrict();
  } catch (err) {
    console.error("[ui-text] could not read the UI-text overrides, using none", loggableError(err));
    return {};
  }
});

/**
 * Replace the whole override set (the admin editor sends the full object), in
 * one upsert: two first saves at once do not collide on the row's id.
 */
export async function setUiText(data: UiTextOverrides): Promise<void> {
  await db
    .insert(uiText)
    .values({ id: 1, data })
    .onConflictDoUpdate({ target: uiText.id, set: { data: sql`excluded.data`, updatedAt: new Date() } });
}
