import Link from "next/link";
import { translate } from "@/lib/i18n";
import { publicPath } from "@/lib/i18n/public-path";
import { bookHref, bookPagesText, downloadLabel, otherEditionLabel } from "@/lib/landing/book";
import { bookFor, otherEditions, type ShownBook } from "@/lib/landing/landing";
import type { Locale } from "@/lib/schemas/preferences";
import type { LandingConfig } from "@/systems/types";

/** A few questions about the world, and a closing line. */
export function LandingQuestions({ questions }: { questions: NonNullable<LandingConfig["questions"]> }) {
  return (
    <section className="mx-auto max-w-3xl px-6 py-16 text-center font-display text-[clamp(22px,2.1vw,28px)] leading-normal md:py-24">
      <p className="text-balance text-text-base">{questions.text}</p>
      <p className="mt-6 text-balance text-accent-gold">{questions.closing}</p>
    </section>
  );
}

/** The world map across the page, with a link to its wiki page. */
export function LandingMap({ map, locale }: { map: NonNullable<LandingConfig["map"]>; locale: Locale }) {
  return (
    <section className="relative h-[420px] overflow-hidden border-y border-accent-gold/35 md:h-[min(76vh,760px)]">
      <img src={map.image} alt={translate("landing.mapAlt", locale)} loading="lazy" className="h-full w-full object-cover object-[50%_47%]" />
      <Link
        href={map.href}
        className="absolute bottom-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded border border-accent-gold bg-[rgba(9,13,28,.86)] px-8 py-3.5 font-semibold text-white transition hover:bg-[rgba(9,13,28,1)]"
      >
        {map.label}
      </Link>
    </section>
  );
}

/** The ways in: making a character, playing, reading. */
export function LandingWays({ ways }: { ways: NonNullable<LandingConfig["ways"]> }) {
  return (
    <section className="mx-auto grid max-w-5xl gap-7 px-6 py-16 md:grid-cols-3 md:gap-11 md:py-24">
      {ways.map((way) => (
        <Link key={way.href} href={way.href} className="group border-t border-accent-gold/40 pt-5">
          <h2 className="text-pretty font-(family-name:--font-cinzel) text-xl leading-snug text-accent-gold decoration-1 underline-offset-[6px] group-hover:underline">
            {way.title}
          </h2>
          <p className="mt-2.5 text-text-muted">{way.text}</p>
        </Link>
      ))}
    </section>
  );
}

const otherLinkCls = "inline-block py-2 text-sm text-text-muted underline underline-offset-4 transition hover:text-accent-gold";

/**
 * The world as a book, free to download without an account. With editions
 * the cover, the button and a line per other language come from them,
 * with a link to the book page; without, the landing's own texts as before.
 */
export function LandingBook({ book, locale }: { book: NonNullable<LandingConfig["book"]>; locale: Locale }) {
  const shown = bookFor(book, locale);
  return (
    <section className="mx-auto grid max-w-5xl items-center gap-8 px-6 pb-16 md:grid-cols-[300px_1fr] md:gap-16 md:pb-24">
      <img src={shown.edition?.cover ?? book.cover} alt={translate("landing.coverAlt", locale)} loading="lazy" className="mx-auto w-56 rounded-r shadow-[0_22px_50px_rgba(0,0,0,.55)] md:w-full" />
      <div>
        <h2 className="text-balance font-(family-name:--font-cinzel) text-[clamp(28px,3.2vw,42px)] leading-tight text-accent-gold">{book.heading}</h2>
        <p className="mb-7 mt-4 font-display text-xl text-text-base">{shown.edition ? bookPagesText(shown.edition, locale) : book.text}</p>
        {/* A plain link: the address is a file, not a page the router can open. */}
        <a
          href={bookHref(shown.lang)}
          download
          rel="nofollow"
          className="block rounded border border-accent-gold bg-accent-gold px-8 py-3.5 text-center font-semibold text-[#17130a] transition hover:brightness-110 sm:inline-block"
        >
          {shown.edition ? downloadLabel(shown.lang, shown.edition, locale) : book.label}
        </a>
        {shown.edition ? (
          <BookEditionLinks book={book} shown={shown} locale={locale} />
        ) : (
          book.fileSv && book.other && (
            <p className="mt-4 text-center sm:text-left">
              <a href={bookHref(shown.lang === "sv" ? "en" : "sv")} download rel="nofollow" className={otherLinkCls}>
                {book.other}
              </a>
            </p>
          )
        )}
      </div>
    </section>
  );
}

/** The book in the other languages, one link each, and the way to the book page. */
function BookEditionLinks({ book, shown, locale }: { book: NonNullable<LandingConfig["book"]>; shown: ShownBook; locale: Locale }) {
  return (
    <ul className="mt-4 text-center sm:text-left">
      {otherEditions(book, shown.lang).map(({ lang, edition }) => (
        <li key={lang}>
          <a href={bookHref(lang)} download rel="nofollow" hrefLang={lang} className={otherLinkCls}>
            {otherEditionLabel(lang, edition, locale)}
          </a>
        </li>
      ))}
      <li>
        <Link href={publicPath("/book", locale)} className="inline-block py-2 text-sm font-semibold text-accent-gold underline-offset-4 hover:underline">
          {translate("landing.bookMore", locale)}
        </Link>
      </li>
    </ul>
  );
}
