import Link from "next/link";
import { getBooks } from "@/lib/db/queries/wiki";
import { WikiSearch } from "@/components/wiki/WikiSearch";
import { WikiBookMenu } from "@/components/wiki/WikiBookMenu";
import { WikiBackLink } from "@/components/wiki/WikiBackLink";
import { PendingHint } from "@/components/ui/pending-hint";
import { T } from "@/components/ui/t";
import { WikiLocaleSwitch } from "@/components/wiki/WikiLocaleSwitch";
import { getRequestLocale } from "@/lib/i18n/request-locale";
import { byShownOrder, localizeBook } from "@/lib/wiki/localize";
import { AddressLocale } from "@/components/i18n/AddressLocale";
import { publicPath } from "@/lib/i18n/public-path";
import { WikiLocaleRefresh } from "@/components/wiki/WikiLocaleRefresh";

export const dynamic = "force-dynamic";

export default async function WikiLayout({ children }: { children: React.ReactNode }) {
  const [rows, locale] = await Promise.all([getBooks(), getRequestLocale()]);
  // The book menu in the language of the address. This layout and each page
  // segment mount their own WikiLocaleRefresh: the router can keep either one
  // from the other language.
  const books = rows.map((b) => localizeBook(b, locale)).sort(byShownOrder(locale));

  return (
    <AddressLocale locale={locale}>
      <WikiLocaleRefresh served={locale} />
      <div className="min-h-screen bg-bg-base">
        <header className="border-b border-border bg-bg-surface/80 backdrop-blur-sm sticky top-0 z-30">
          {/* Mobil: två rader (nav-rad + fullbredds sökrad) - en enda h-14-rad
              fick inte plats under ~650px och tryckte ut sökfältet ur viewporten. */}
          <div className="max-w-[90rem] mx-auto px-4 sm:px-6 lg:px-8 flex flex-wrap items-center gap-x-3 gap-y-2 py-2 md:h-14 md:flex-nowrap md:gap-4 md:py-0">
            <WikiBackLink />
            <Link prefetch={false} href={publicPath("/wiki", locale)} className="shrink-0 font-display text-xl text-accent-gold hover:text-accent-gold/80 transition-colors">
              <T k="sidebar.wiki" />
              <PendingHint />
            </Link>
            <WikiBookMenu books={books.map((b) => ({ slug: b.slug, title: b.title }))} />
            <div className="order-last flex w-full items-center gap-2 md:order-none md:ml-auto md:w-80">
              <div className="min-w-0 flex-1">
                <WikiSearch />
              </div>
              <WikiLocaleSwitch />
            </div>
          </div>
        </header>
        <main className="max-w-[90rem] mx-auto px-4 sm:px-6 lg:px-8 py-10">
          {children}
        </main>
      </div>
    </AddressLocale>
  );
}
