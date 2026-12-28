import Link from "next/link";
import { translate } from "@/lib/i18n";
import { bookDate, bookHref, bookNumber, downloadLabel, editionLanguageFact, otherEditionLabel, type StartWay } from "@/lib/landing/book";
import { otherEditions, type ShownBook } from "@/lib/landing/landing";
import type { Locale } from "@/lib/schemas/preferences";
import type { BookEdition } from "@/lib/schemas/system-data";
import type { LandingConfig } from "@/systems/types";

// The parts of the book page, each a section of its own. Server
// Components: every link is a plain link, so the page works without JavaScript.

type Book = NonNullable<LandingConfig["book"]>;
type Shown = ShownBook & { readonly edition: BookEdition };

const sectionCls = "mx-auto max-w-5xl px-6 py-12 md:py-16";
const headingCls = "text-balance font-(family-name:--font-cinzel) text-[clamp(24px,2.6vw,34px)] leading-tight text-accent-gold";

/** The cover, the title, the lead, the download and the other languages. */
export function BookHero({ book, shown, locale }: { book: Book; shown: Shown; locale: Locale }) {
  const others = otherEditions(book, shown.lang);
  return (
    <section className="mx-auto grid max-w-5xl items-center gap-8 px-6 pb-12 pt-6 md:grid-cols-[320px_1fr] md:gap-16 md:pb-16 md:pt-12">
      <img
        src={shown.edition.cover}
        alt={translate("landing.coverAlt", locale)}
        width={640}
        height={905}
        className="mx-auto h-auto w-56 rounded-r shadow-[0_22px_50px_rgba(0,0,0,.55)] md:w-full"
      />
      <div className="min-w-0">
        <h1 className="text-balance font-(family-name:--font-cinzel) text-[clamp(32px,4vw,52px)] leading-tight text-accent-gold">{translate("bookPage.title", locale)}</h1>
        <p className="mb-7 mt-4 text-pretty font-display text-xl text-text-base">{translate("bookPage.lead", locale)}</p>
        {/* A plain link: the address is a file, not a page the router can open. */}
        <a
          href={bookHref(shown.lang)}
          download
          rel="nofollow"
          hrefLang={shown.lang}
          className="block rounded border border-accent-gold bg-accent-gold px-8 py-3.5 text-center font-semibold text-[#17130a] transition hover:brightness-110 sm:inline-block"
        >
          {downloadLabel(shown.lang, shown.edition, locale)}
        </a>
        {others.length > 0 && (
          <ul className="mt-4 text-center sm:text-left">
            {others.map(({ lang, edition }) => (
              <li key={lang}>
                <a href={bookHref(lang)} download rel="nofollow" hrefLang={lang} className="inline-block py-2 text-sm text-text-muted underline underline-offset-4 transition hover:text-accent-gold">
                  {otherEditionLabel(lang, edition, locale)}
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** What the reader's edition is: language, pages, file, version, author and price. */
export function BookFacts({ author, shown, locale }: { author: string | undefined; shown: Shown; locale: Locale }) {
  const { edition } = shown;
  const facts: [string, string][] = [
    [translate("bookPage.factLanguage", locale), editionLanguageFact(shown.lang, locale)],
    [translate("bookPage.factPages", locale), bookNumber(edition.pages, locale)],
    [translate("bookPage.factFile", locale), translate("bookPage.factFileValue", locale, { size: bookNumber(edition.sizeMb, locale) })],
    [translate("bookPage.factVersion", locale), bookDate(edition.version, locale)],
    ...(author ? [[translate("bookPage.factAuthor", locale), author] satisfies [string, string]] : []),
    [translate("bookPage.factPrice", locale), translate("bookPage.factPriceValue", locale)],
  ];
  return (
    <section className={`${sectionCls} border-t border-accent-gold/25`}>
      <h2 className={headingCls}>{translate("bookPage.factsHeading", locale)}</h2>
      <dl className="mt-6 grid grid-cols-1 gap-x-10 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
        {facts.map(([label, value]) => (
          <div key={label} className="border-l-2 border-accent-gold/40 pl-4">
            <dt className="text-xs uppercase tracking-widest text-text-faint">{label}</dt>
            <dd className="mt-1 font-display text-lg text-text-base">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** A few pages of the edition, as images; not shown without any. */
export function BookInside({ samples, locale }: { samples: readonly string[]; locale: Locale }) {
  if (samples.length === 0) return null;
  return (
    <section className={sectionCls}>
      <h2 className={headingCls}>{translate("bookPage.insideHeading", locale)}</h2>
      <div className="mt-6 grid gap-6 md:grid-cols-2">
        {samples.map((src) => (
          <img
            key={src}
            src={src}
            alt={translate("bookPage.insideAlt", locale)}
            loading="lazy"
            width={1400}
            height={990}
            className="h-auto w-full rounded border border-accent-gold/25 shadow-[0_16px_40px_rgba(0,0,0,.5)]"
          />
        ))}
      </div>
    </section>
  );
}

/** The world in the game the reader already plays. */
export function BookOtherRules({ locale }: { locale: Locale }) {
  return (
    <section className={sectionCls}>
      <div className="max-w-3xl">
        <h2 className={headingCls}>{translate("bookPage.otherRulesHeading", locale)}</h2>
        <p className="mt-4 text-pretty font-display text-xl leading-relaxed text-text-muted">{translate("bookPage.otherRulesText", locale)}</p>
      </div>
    </section>
  );
}

/** Where to go from the book: the ready adventures, the character sheet to print, the wiki. */
export function BookStart({ ways, locale }: { ways: readonly StartWay[]; locale: Locale }) {
  return (
    <section className={`${sectionCls} border-t border-accent-gold/25`}>
      <h2 className={headingCls}>{translate("bookPage.startHeading", locale)}</h2>
      <ul className="mt-6 grid gap-7 md:grid-cols-3 md:gap-11">
        {ways.map((way) => (
          <li key={way.href} className="border-t border-accent-gold/40 pt-5">
            {way.file ? (
              <a href={way.href} download rel="nofollow" className="group block">
                <StartWayText way={way} />
              </a>
            ) : (
              <Link prefetch={false} href={way.href} className="group block">
                <StartWayText way={way} />
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function StartWayText({ way }: { way: StartWay }) {
  return (
    <>
      <span className="block text-pretty font-(family-name:--font-cinzel) text-xl leading-snug text-accent-gold decoration-1 underline-offset-[6px] group-hover:underline">{way.title}</span>
      <span className="mt-2.5 block text-text-muted">{way.text}</span>
    </>
  );
}
