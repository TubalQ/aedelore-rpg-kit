import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { T } from "@/components/ui/t";
import { ForumFooterLink } from "@/components/layout/forum-footer-link";
import { AddressLocale } from "@/components/i18n/AddressLocale";
import { WikiLocaleRefresh } from "@/components/wiki/WikiLocaleRefresh";
import { LandingNav } from "@/components/landing/landing-nav";
import { BookFacts, BookHero, BookInside, BookOtherRules, BookStart } from "@/components/book/book-sections";
import { auth } from "@/lib/auth/config";
import { getReadyCampaignsBookSlug } from "@/lib/db/queries/wiki";
import { translate } from "@/lib/i18n";
import { LOCALE_INFO } from "@/lib/i18n/locales";
import { publicPath } from "@/lib/i18n/public-path";
import { getRequestLocale } from "@/lib/i18n/request-locale";
import { bookStartWays } from "@/lib/landing/book";
import { pageEdition } from "@/lib/landing/landing";
import type { Locale } from "@/lib/schemas/preferences";
import { languageAlternates } from "@/lib/seo/alternates";
import { loadActiveSystem } from "@/systems/load";

// The book page: the world book in the reader's language, or the
// English one where there is no edition in it, with what it is, a look inside
// and where to go from it. Public, one address per language like the landing,
// and without editions in the game data there is no page.
export const dynamic = "force-dynamic";

async function shownBook(locale: Locale) {
  const { theme, landing } = await loadActiveSystem();
  const book = landing.book;
  const shown = book && pageEdition(book, locale);
  return book && shown ? { theme, book, shown } : null;
}

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getRequestLocale();
  const found = await shownBook(locale);
  if (!found) return {};
  const title = translate("bookPage.metaTitle", locale);
  const description = translate("bookPage.metaDescription", locale);
  const image = found.shown.edition.cover;
  return {
    title,
    description,
    alternates: languageAlternates("/book", locale),
    openGraph: { type: "website", title, description, url: publicPath("/book", locale), siteName: found.theme.name, locale: LOCALE_INFO[locale].tag.replace("-", "_"), images: [{ url: image, alt: translate("landing.coverAlt", locale) }] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default async function BookPage() {
  const locale = await getRequestLocale();
  const [found, session, adventuresBook] = await Promise.all([shownBook(locale), auth(), getReadyCampaignsBookSlug()]);
  if (!found) notFound();
  const { theme, book, shown } = found;
  const nav = [
    { href: publicPath("/", locale), label: theme.name },
    { href: publicPath("/wiki", locale), label: translate("sidebar.wiki", locale) },
  ];
  return (
    <AddressLocale locale={locale}>
      <div className="landing relative min-h-screen bg-bg-base text-text-base" style={{ "--color-accent-gold": theme.accentColor } as React.CSSProperties}>
        <WikiLocaleRefresh served={locale} />
        <LandingNav landing={{ sideNav: nav }} signedIn={Boolean(session?.user?.id)} />
        <main className="pt-16 md:pt-20">
          <BookHero book={book} shown={shown} locale={locale} />
          <BookFacts author={book.author} shown={shown} locale={locale} />
          <BookInside samples={shown.edition.samples} locale={locale} />
          <BookOtherRules locale={locale} />
          <BookStart ways={bookStartWays(adventuresBook, shown.lang, shown.edition, locale)} locale={locale} />
        </main>
        <footer className="border-t border-border py-12 text-center">
          <p className="text-sm">
            <Link href={publicPath("/privacy", locale)} className="text-text-muted hover:text-accent-gold hover:underline"><T k="privacy.link" /></Link>
          </p>
          <ForumFooterLink />
        </footer>
      </div>
    </AddressLocale>
  );
}
