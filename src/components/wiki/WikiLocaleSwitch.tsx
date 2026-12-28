"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, type FocusEvent, type KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";
import { usePageLocale, useT } from "@/lib/i18n";
import { preloadDictionary } from "@/lib/i18n/use-t";
import { LOCALE_INFO, LOCALE_OPTIONS } from "@/lib/i18n/locales";
import { publicPath, readPublicPath } from "@/lib/i18n/public-path";
import { useLocaleStore } from "@/stores/locale-store";
import { cn } from "@/lib/utils/cn";

/**
 * The language of a public page: a small menu with a link to the same page in
 * each language, named in itself. The links are in the page also while the
 * menu is closed, so search engines find them, and <details> opens without
 * JavaScript. Following one is also the reader's choice for the rest of the
 * site; signed in, it follows the account as on the settings page. Not
 * prefetched: the proxy notes which language's pages are read.
 */
export function WikiLocaleSwitch() {
  const { t } = useT();
  // The language of the address, which the links below lead to, even while its labels load.
  const locale = usePageLocale();
  const setLocale = useLocaleStore((s) => s.setLocale);
  const pathname = usePathname() ?? "/";
  const query = useSearchParams()?.toString();
  const path = `${readPublicPath(pathname)?.path ?? "/"}${query ? `?${query}` : ""}`;
  const menu = useRef<HTMLDetailsElement>(null);
  const current = LOCALE_INFO[locale];

  useEffect(() => {
    const onOutside = (e: PointerEvent): void => {
      if (menu.current && !menu.current.contains(e.target as Node)) menu.current.open = false;
    };
    document.addEventListener("pointerdown", onOutside);
    return () => document.removeEventListener("pointerdown", onOutside);
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDetailsElement>): void => {
    if (e.key !== "Escape" || !e.currentTarget.open) return;
    e.currentTarget.open = false;
    e.currentTarget.querySelector("summary")?.focus();
  };
  // Tabbing out closes it. Safari gives a clicked link no focus (relatedTarget
  // is null then), and the menu must stay for the click to land.
  const onBlur = (e: FocusEvent<HTMLDetailsElement>): void => {
    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
  };
  const choose = (id: (typeof LOCALE_OPTIONS)[number]["id"]): void => {
    if (menu.current) menu.current.open = false;
    preloadDictionary(id);
    setLocale(id);
  };

  return (
    <details ref={menu} onKeyDown={onKeyDown} onBlur={onBlur} className="group relative shrink-0 text-xs">
      <summary
        aria-label={`${t("settings.language")}: ${current.label} (${current.code})`}
        className="flex min-h-9 cursor-pointer list-none items-center gap-1 rounded-md border border-border px-2.5 font-semibold text-accent-gold transition-colors hover:border-accent-gold/50 md:min-h-7 md:px-2 [&::-webkit-details-marker]:hidden"
      >
        {current.code}
        <ChevronDown size={12} aria-hidden="true" className="transition-transform group-open:rotate-180" />
      </summary>
      <ul
        aria-label={t("settings.language")}
        className="absolute right-0 top-full z-40 mt-2 w-40 rounded-lg border border-border bg-bg-overlay p-1.5 text-sm shadow-2xl"
      >
        {LOCALE_OPTIONS.map((opt) => (
          <li key={opt.id}>
            <Link
              prefetch={false}
              href={publicPath(path, opt.id)}
              lang={opt.id}
              hrefLang={opt.id}
              aria-current={locale === opt.id ? "true" : undefined}
              onClick={() => choose(opt.id)}
              className={cn(
                "flex min-h-11 items-center justify-between rounded-md px-3 transition-colors md:min-h-9",
                locale === opt.id ? "bg-bg-elevated font-medium text-accent-gold" : "text-text-muted hover:bg-bg-elevated hover:text-text-base",
              )}
            >
              {opt.label}
              {locale === opt.id && <Check size={14} aria-hidden="true" />}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}
