import Link from "next/link";
import { LANDING_ART } from "@/lib/landing/landing";
import type { TextOf } from "@/lib/i18n/game-texts";
import type { LandingConfig, ThemeConfig } from "@/systems/types";

/** The landing's first screen: the art, the name, a line and the two calls to action. `text` gives the theme's texts in the reader's language; the landing's are already in it. */
export function LandingHero({ theme, hero, text }: { theme: ThemeConfig; hero: LandingConfig["hero"]; text: TextOf }) {
  const image = hero.image || (theme.hero?.image ? `${LANDING_ART}/${theme.hero.image}` : "");
  return (
    <header className="relative flex min-h-svh flex-col items-center overflow-hidden px-6 pt-[max(6.5svh,5.75rem)] text-center">
      {image && (
        <picture>
          {hero.imageMobile && <source media="(max-width: 767px)" srcSet={hero.imageMobile} />}
          <img
            src={image}
            alt=""
            fetchPriority="high"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[27%_50%] md:object-[50%_40%]"
          />
        </picture>
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, rgba(7,10,24,.62) 0%, rgba(7,10,24,.28) 34%, rgba(7,10,24,0) 52%, rgba(7,10,24,.6) 82%, var(--color-bg-base) 100%)",
        }}
      />
      {/* On a phone the presentation reaches up over the harbour: a darker ground behind the words. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[58%] bg-linear-to-t from-[rgba(7,10,24,.85)] via-[rgba(7,10,24,.62)] via-55% to-transparent md:hidden"
      />
      <div className="relative z-10">
        <p className="font-(family-name:--font-cinzel) text-[clamp(14px,1.5vw,22px)] uppercase leading-none tracking-[.22em] text-[#eadcb4]">
          {hero.overline || text(theme.hero?.eyebrow ?? null)}
        </p>
        <h1 className="mt-[.12em] font-(family-name:--font-cinzel) text-[clamp(44px,min(6.4vw,12svh),124px)] uppercase leading-[1.08] tracking-[.06em] text-[#f8dd94] [text-shadow:0_2px_26px_rgba(4,6,18,.8)]">
          {theme.name}
        </h1>
      </div>
      <div className="relative z-10 mt-auto w-full pb-[5svh] pt-10">
        <p className="mx-auto max-w-[22em] text-balance font-display text-[clamp(22px,1.9vw,32px)] leading-snug text-white [text-shadow:0_1px_14px_#000,0_0_3px_#000] md:max-w-none">
          {hero.line || text(theme.tagline ?? null)}
        </p>
        {hero.intro && (
          <p className="mx-auto mt-3 max-w-[42em] text-balance text-sm leading-relaxed text-white/90 [text-shadow:0_1px_10px_#000,0_0_3px_#000] md:text-base">
            {hero.intro}
          </p>
        )}
        <div className="mt-5 flex flex-col items-center justify-center gap-3.5 sm:flex-row">
          <Link
            href={hero.ctaPrimary.href}
            className="w-full max-w-80 rounded border border-accent-gold bg-accent-gold px-8 py-3.5 font-semibold text-[#17130a] transition hover:brightness-110 sm:w-auto"
          >
            {hero.ctaPrimary.label}
          </Link>
          <Link
            href={hero.ctaSecondary.href}
            className="w-full max-w-80 rounded border border-accent-gold bg-[rgba(9,13,28,.62)] px-8 py-3.5 font-semibold text-white transition hover:bg-[rgba(9,13,28,.85)] sm:w-auto"
          >
            {hero.ctaSecondary.label}
          </Link>
        </div>
      </div>
    </header>
  );
}
