import type { Metadata } from "next";
import Link from "next/link";
import { loadActiveSystem } from "@/systems/load";
import { T } from "@/components/ui/t";
import { ForumFooterLink } from "@/components/layout/forum-footer-link";
import { auth } from "@/lib/auth/config";
import { getRequestLocale } from "@/lib/i18n/request-locale";
import { readerText } from "@/lib/i18n/game-texts";
import { localizeLanding } from "@/lib/landing/localize";
import { pageEdition } from "@/lib/landing/landing";
import { LandingNav } from "@/components/landing/landing-nav";
import { LandingHero } from "@/components/landing/landing-hero";
import { LandingBook, LandingMap, LandingQuestions, LandingWays } from "@/components/landing/landing-sections";
import { LandingChapter } from "@/components/landing/landing-chapter";
import { LandingCinematic } from "@/components/landing/landing-cinematic";
import { LandingClasses, LandingRaces } from "@/components/landing/landing-cards";
import { WikiLocaleRefresh } from "@/components/wiki/WikiLocaleRefresh";
import { AddressLocale } from "@/components/i18n/AddressLocale";
import { languageAlternates } from "@/lib/seo/alternates";
import { publicPath } from "@/lib/i18n/public-path";

// Rendered per request for the visitor: the nav reads the session, so the
// page must never be prerendered or cached as someone else's.
export const dynamic = "force-dynamic";

/** The landing's own title and description in the reader's language; without them the layout's. */
export async function generateMetadata(): Promise<Metadata> {
  const [{ landing, texts }, locale] = await Promise.all([loadActiveSystem(), getRequestLocale()]);
  const { seo } = localizeLanding(landing, locale, texts);
  return { ...(seo && { title: seo.title, description: seo.description }), alternates: languageAlternates("/", locale) };
}

export default async function LandingPage() {
  // Live theme + landing content from the DB-backed active system, in the
  // reader's language. A section without content is not shown.
  const [{ theme, landing: stored, texts }, session, locale] = await Promise.all([loadActiveSystem(), auth(), getRequestLocale()]);
  const landing = localizeLanding(stored, locale, texts);
  return (
    <AddressLocale locale={locale}>
      <div className="landing relative min-h-screen bg-bg-base text-text-base" style={{ "--color-accent-gold": theme.accentColor } as React.CSSProperties}>
        <WikiLocaleRefresh served={locale} />
        <LandingNav landing={landing} signedIn={Boolean(session?.user?.id)} />
        <main>
          <LandingHero theme={theme} hero={landing.hero} text={readerText(texts?.theme, locale)} />
          {landing.questions && <LandingQuestions questions={landing.questions} />}
          {landing.map && <LandingMap map={landing.map} locale={locale} />}
          {landing.ways && landing.ways.length > 0 && <LandingWays ways={landing.ways} />}
          {landing.book && <LandingBook book={landing.book} locale={locale} />}
          {landing.world.verses.length > 0 && <LandingChapter id="world" chapter={landing.world} />}
          {landing.cinematic.image && <LandingCinematic cinematic={landing.cinematic} />}
          {landing.ages.verses.length > 0 && <LandingChapter id="ages" chapter={landing.ages} />}
          <LandingRaces races={landing.races} locale={locale} />
          <LandingClasses classes={landing.classes} locale={locale} />
        </main>
        <footer className="border-t border-border py-12 text-center">
          <p className="text-sm text-text-faint">{landing.footer}</p>
          {landing.book && pageEdition(landing.book, locale) && (
            <p className="mt-3 text-sm">
              <Link href={publicPath("/book", locale)} className="text-text-muted hover:text-accent-gold hover:underline"><T k="bookPage.title" /></Link>
            </p>
          )}
          <p className="mt-3 text-sm">
            <Link href={publicPath("/privacy", locale)} className="text-text-muted hover:text-accent-gold hover:underline"><T k="privacy.link" /></Link>
          </p>
          <ForumFooterLink />
        </footer>
      </div>
    </AddressLocale>
  );
}
