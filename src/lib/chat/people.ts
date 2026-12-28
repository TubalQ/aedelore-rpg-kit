import { LOCALE_INFO } from "@/lib/i18n/locales";
import type { TranslationKey } from "@/lib/i18n";
import type { Locale } from "@/lib/schemas/preferences";
import type { ChatPerson, ChatSummary, ChatThreadSummary } from "@/lib/schemas/chat";

// How the chat names people and times. A person is their character's
// name in the campaign with the display name small under it; the DM is "DM"
// with their display name. Never the account name from the sign-in.

type T = (key: TranslationKey, vars?: Record<string, string | number>) => string;

export interface PersonLabel {
  name: string;
  /** The smaller line under the name, if there is one to show. */
  detail: string | null;
}

export function personLabel(person: ChatPerson | undefined, t: T): PersonLabel {
  if (!person) return { name: t("campaign.unnamedPlayer"), detail: null };
  if (person.role === "dm") return { name: t("campaign.dm"), detail: person.displayName ?? person.characterName };
  const name = person.characterName ?? person.displayName ?? t("campaign.unnamedPlayer");
  return { name, detail: person.characterName && person.displayName ? person.displayName : null };
}

/** The time of a message: the clock today, the date and the clock before that. */
export function chatTime(iso: string, locale: Locale, now: Date = new Date()): string {
  const at = new Date(iso);
  const tag = LOCALE_INFO[locale].tag;
  const today = at.toDateString() === now.toDateString();
  return new Intl.DateTimeFormat(tag, today ? { timeStyle: "short" } : { dateStyle: "short", timeStyle: "short" }).format(at);
}

/** The unread count as the badge shows it. */
export function unreadText(count: number, cap: number): string {
  return count > cap ? `${cap}+` : String(count);
}

/** The person a direct conversation is with, and its summary. */
export interface DirectThread {
  person: ChatPerson;
  thread: ChatThreadSummary;
  blocked: boolean;
}

/**
 * The summary's direct conversations with their people: those with something
 * unread first, then the most recent, and the people not yet written with
 * last, in the summary's order (the DM first, then by name).
 */
export function directThreads(summary: ChatSummary): DirectThread[] {
  const byPerson = new Map(summary.threads.map((t) => [t.with, t]));
  const blocked = new Set(summary.blocked);
  const rows = summary.people.map((person) => ({
    person,
    thread: byPerson.get(person.id) ?? { with: person.id, unread: 0, lastId: null, lastAt: null },
    blocked: blocked.has(person.id),
  }));
  const unread = (d: DirectThread): number => (d.thread.unread > 0 ? 1 : 0);
  // Array.prototype.sort is stable: equal rows keep the summary's order.
  return rows.sort((a, b) => unread(b) - unread(a) || (b.thread.lastId ?? 0) - (a.thread.lastId ?? 0));
}
