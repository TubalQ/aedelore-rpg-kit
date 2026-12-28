import { translate } from "@/lib/i18n";
import type { Locale } from "@/lib/schemas/preferences";

/**
 * In a list, next to a page a reader in another language gets in English (it
 * has no version in theirs). Nothing next to a page shown in the reader's
 * language. Rendered on the server, which knows the reader's language.
 */
export function EnglishOnlyBadge({ lang, locale }: { lang: Locale; locale: Locale }) {
  if (locale === lang) return null;
  return (
    <span
      lang="en"
      title={translate("wiki.englishOnlyBadgeTitle", locale)}
      className="ml-2 inline-block rounded border border-border px-1 align-middle text-[10px] font-semibold uppercase tracking-wide text-text-faint"
    >
      {translate("wiki.englishOnlyBadge", locale)}
    </span>
  );
}
