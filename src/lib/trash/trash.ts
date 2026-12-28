import { LOCALE_INFO } from "@/lib/i18n/locales";
import type { TrashCategory, TrashData } from "@/hooks/useTrash";
import type { Locale } from "@/stores/locale-store";

/** How long after arming a permanent delete before the confirming click counts. */
export const CONFIRM_DELAY_MS = 600;

/** Whether the trash holds any wiki book, chapter or page. */
export function hasWikiTrash(data: TrashData): boolean {
  return (
    (data?.wikiBooks?.length ?? 0) > 0 ||
    (data?.wikiChapters?.length ?? 0) > 0 ||
    (data?.wikiPages?.length ?? 0) > 0
  );
}

/** Whether the trash holds nothing at all. */
export function isTrashEmpty(data: TrashData): boolean {
  return (
    data.characters.length === 0 &&
    data.campaigns.length === 0 &&
    data.sessions.length === 0 &&
    !hasWikiTrash(data)
  );
}

/** The key of a row in the trash, which the confirm state remembers. */
export function trashRowKey(type: TrashCategory, id: number): string {
  return `${type}-${id}`;
}

/**
 * What a click on a row's delete button does: the first click arms it, and
 * the confirming click must come a moment after the button turned red.
 */
export function deleteClick(
  confirmId: string | null,
  key: string,
  armedAt: number,
  now: number,
): "arm" | "wait" | "delete" {
  if (confirmId !== key) return "arm";
  // A double click used to arm and confirm at once, deleting for good.
  if (now - armedAt < CONFIRM_DELAY_MS) return "wait";
  return "delete";
}

/** The date a row went to the trash, in the player's language. */
export function formatTrashDate(d: string, locale: Locale): string {
  return new Date(d).toLocaleDateString(LOCALE_INFO[locale].tag, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** A session's row: its campaign and title, or its number when it has no title. */
export function sessionTrashName(
  s: TrashData["sessions"][number],
  untitled: (n: number) => string,
): string {
  // An untitled session showed an empty row.
  return `${s.campaignName} · ${s.title?.trim() ? s.title : untitled(s.sessionNumber)}`;
}
