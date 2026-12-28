"use client";

import { useCallback, useContext, useEffect, useSyncExternalStore } from "react";
import { useLocaleStore } from "@/stores/locale-store";
import { useToastStore } from "@/stores/toast-store";
import { errorMessage } from "@/lib/api/error-message";
import { AddressLocaleContext, GameTextsContext, RequestLocaleContext } from "./locale-context";
import { hasDictionary, loadDictionary, subscribeDictionaries } from "./dictionary-holder";
import { translate, type TranslationKey } from "./index";
import { LOCALES, type Locale } from "@/lib/schemas/preferences";

/** The failed loads already shown: every useT on the page waits for the same one. */
const shownFailures = new WeakSet<object>();

function showLoadFailure(error: unknown): void {
  if (typeof error === "object" && error !== null) {
    if (shownFailures.has(error)) return;
    shownFailures.add(error);
  }
  useToastStore.getState().addToast(errorMessage(error), "error");
}

/**
 * Starts loading a language's dictionary as the reader picks it, before the
 * pages ask for it; a failure is shown once, however many wait for it.
 */
export function preloadDictionary(locale: Locale): void {
  loadDictionary(locale).catch(showLoadFailure);
}

const noDictionaries = (): boolean => false;
const localesOf = (key: string): Locale[] => LOCALES.filter((l) => key.split(",").includes(l));

/**
 * Whether the browser holds the dictionaries of all `locales`, for code that
 * translates into a language other than the reader's (translate shows a
 * language it lacks in the one the server sent). Loads those it lacks; a
 * failure is shown as an error. False on the server and while hydrating, so
 * the two renders agree: hold back what needs them until this is true.
 */
export function useDictionaries(locales: readonly Locale[]): boolean {
  // A string, so that a new array of the same languages neither loads again nor resubscribes.
  const key = LOCALES.filter((l) => locales.includes(l)).join(",");
  const all = useCallback((): boolean => localesOf(key).every(hasDictionary), [key]);
  const ready = useSyncExternalStore(subscribeDictionaries, all, noDictionaries);
  useEffect(() => {
    for (const l of localesOf(key)) preloadDictionary(l);
  }, [key]);
  return ready;
}

/**
 * The reader's language: on a public page, the language of its address
 * (AddressLocaleContext). Elsewhere, until the store has read this browser's
 * choice, the language the server rendered in (RequestLocaleContext), so the
 * server render and the first browser render agree; after that, the store.
 * Without a provider (tests), the store.
 *
 * Links on a public page are built in it (publicPath): unlike useT's
 * `locale`, it does not wait for the language's labels, so a reader who just
 * chose a language is not sent back to the one the page was rendered in.
 */
export function usePageLocale(): Locale {
  const stored = useLocaleStore((s) => s.locale);
  const hydrated = useLocaleStore((s) => s.hydrated);
  const request = useContext(RequestLocaleContext);
  const address = useContext(AddressLocaleContext);
  return address ?? (hydrated || request === null ? stored : request);
}

/**
 * The labels in the reader's language (usePageLocale).
 *
 * The browser holds only the dictionaries the server sent (dictionary-holder.ts).
 * Until the wanted language's has loaded, the labels stay in the language the
 * server rendered in; a load that fails is shown as an error. `locale` is the
 * language the labels are shown in: build a link's address with
 * usePageLocale instead.
 */
export function useT() {
  const request = useContext(RequestLocaleContext);
  // Read so that a component shows the game's texts again when they arrive in another language.
  const gameTexts = useContext(GameTextsContext);
  const wanted = usePageLocale();
  // The same on the server and in the first browser render: the server has
  // every dictionary, and the browser has the one of the language it rendered in.
  const has = (): boolean => hasDictionary(wanted);
  const ready = useSyncExternalStore(subscribeDictionaries, has, has);
  const locale = ready ? wanted : (request ?? wanted);

  useEffect(() => {
    if (!ready) preloadDictionary(wanted);
  }, [ready, wanted]);

  // Stable while the language and the game's texts are: a t in an effect's or
  // memo's dependencies does not rerun it on every render.
  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => translate(key, locale, vars),
    // gameTexts: a new t when the game's texts change, so memos using t recompute.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [locale, gameTexts],
  );
  return { t, locale };
}
