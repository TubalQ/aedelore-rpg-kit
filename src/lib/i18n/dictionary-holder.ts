import { z } from "zod";
import { api } from "@/lib/api/client";
import { LocaleSchema, type Locale } from "@/lib/schemas/preferences";
import { BUNDLED_DICTIONARIES } from "@/lib/i18n/dictionaries";
import type { TranslationKey } from "./sv";

// ─── The dictionaries this JS context holds ─────────────
//
// The server (and the tests) have every language bundled
// (dictionaries.ts). The browser has none bundled: the root layout sends the
// reader's (Providers registers it during render, before any child renders),
// and a change to another language loads that one from /api/i18n/<locale>.
// translate() and useT read through here.

/** A language's texts by key; a further language may lack some. */
export type Dictionary = Readonly<Partial<Record<TranslationKey, string>>>;

/**
 * A language's dictionary as the server sends it to the browser
 * (client-dictionary.ts). `base` holds the English texts of the keys the
 * language lacks, so the browser falls back as the server does without
 * holding the English dictionary. `version` names the server's dictionaries,
 * so a cached answer from before a release is not asked for again.
 */
export interface ServedDictionary {
  readonly locale: Locale;
  readonly version: string;
  readonly texts: Dictionary;
  readonly base: Dictionary;
}

const DictionaryTexts = z.record(z.string(), z.string());
const ServedDictionarySchema = z.object({ locale: LocaleSchema, version: z.string(), texts: DictionaryTexts, base: DictionaryTexts });

const registered = new Map<Locale, ServedDictionary>();
/** The language of the dictionary registered last: translate shows it while another is on its way. */
let served: ServedDictionary | null = null;
const listeners = new Set<() => void>();
const loading = new Map<Locale, Promise<void>>();

function notify(): void {
  for (const listener of listeners) listener();
}

/**
 * Makes a dictionary the server sent available. Called during render by
 * Providers: the listeners hear of it after the render, not during it.
 */
export function registerDictionary(dictionary: ServedDictionary): void {
  // The server has them all, and renders several readers' pages at once.
  if (BUNDLED_DICTIONARIES[dictionary.locale]) return;
  served = dictionary;
  if (registered.get(dictionary.locale) === dictionary) return;
  const known = registered.has(dictionary.locale);
  registered.set(dictionary.locale, dictionary);
  if (!known) queueMicrotask(notify);
}

/** Whether translate has this language's texts here. */
export function hasDictionary(locale: Locale): boolean {
  return BUNDLED_DICTIONARIES[locale] !== undefined || registered.has(locale);
}

/** The language's own texts, when this context holds them. */
export function dictionaryTexts(locale: Locale): Dictionary | undefined {
  return BUNDLED_DICTIONARIES[locale] ?? registered.get(locale)?.texts;
}

/** The English texts of the keys the language lacks, as the server sent them (none where English is bundled). */
export function dictionaryBase(locale: Locale): Dictionary | undefined {
  return registered.get(locale)?.base;
}

/** The language of the dictionary the server sent last, or null where none was sent (the server, the tests). */
export function servedLocale(): Locale | null {
  return served?.locale ?? null;
}

/** For useSyncExternalStore: called when a dictionary arrives. */
export function subscribeDictionaries(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Loads a language's dictionary from the server, once however many ask at the
 * same time. Rejects with the request's error (an ApiError, or an Error for an
 * answer of the wrong shape); a later call asks again.
 */
export function loadDictionary(locale: Locale): Promise<void> {
  if (hasDictionary(locale)) return Promise.resolve();
  const pending = loading.get(locale);
  if (pending) return pending;
  const version = served ? `?v=${encodeURIComponent(served.version)}` : "";
  const load = api<unknown>(`/api/i18n/${locale}${version}`)
    .then((answer) => {
      const parsed = ServedDictionarySchema.safeParse(answer);
      if (!parsed.success || parsed.data.locale !== locale) throw new Error(`The dictionary for "${locale}" came back in a shape the page cannot read`);
      registered.set(locale, parsed.data);
      notify();
    })
    .finally(() => {
      loading.delete(locale);
    });
  loading.set(locale, load);
  return load;
}
