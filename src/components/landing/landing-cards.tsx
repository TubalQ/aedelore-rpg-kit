import Link from "next/link";
import type { ShownLanding } from "@/lib/landing/localize";
import { publicPath } from "@/lib/i18n/public-path";
import type { Locale } from "@/lib/schemas/preferences";

type Card = { readonly slug: string; readonly name: string; readonly desc: string };
type Props = { id: string; chapter: string; heading: string; wikiBook: string; items: readonly Card[]; columns: string; locale: Locale };

/** A heading over cards that each link to their page in the wiki. */
function LandingCards({ id, chapter, heading, wikiBook, items, columns, locale }: Props) {
  return (
    <section id={id} className="mx-auto max-w-5xl scroll-mt-24 px-6 pb-16 md:pb-24">
      {chapter && <p className="mb-2 text-xs uppercase tracking-widest text-text-faint">{chapter}</p>}
      <h2 className="mb-7 font-(family-name:--font-cinzel) text-[clamp(28px,3.2vw,42px)] leading-tight text-accent-gold">{heading}</h2>
      <div className={`grid gap-3.5 ${columns}`}>
        {items.map((item) => (
          <Link
            key={item.slug}
            href={publicPath(`/wiki/${wikiBook}/${item.slug}`, locale)}
            className="rounded-md border border-border bg-bg-surface p-5 transition-colors hover:border-accent-gold"
          >
            <h3 className="font-display text-xl font-semibold text-text-base">{item.name}</h3>
            <p className="mt-2 text-sm text-text-muted">{item.desc}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function LandingRaces({ races, locale }: { races: ShownLanding["races"]; locale: Locale }) {
  return <LandingCards id="races" {...races} locale={locale} columns="sm:grid-cols-2 lg:grid-cols-4" />;
}

export function LandingClasses({ classes, locale }: { classes: ShownLanding["classes"]; locale: Locale }) {
  return <LandingCards id="classes" {...classes} locale={locale} columns="sm:grid-cols-2 lg:grid-cols-3" />;
}
