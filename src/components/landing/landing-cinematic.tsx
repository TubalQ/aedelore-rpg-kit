import { LANDING_ART } from "@/lib/landing/landing";
import type { LandingConfig } from "@/systems/types";

/** Filmiskt band: a full-width image with a quote, between the chapters. */
export function LandingCinematic({ cinematic }: { cinematic: LandingConfig["cinematic"] }) {
  return (
    <section className="relative flex min-h-[62vh] items-center justify-center overflow-hidden px-6 py-[10vh] text-center">
      <img
        src={`${LANDING_ART}/${cinematic.image}`}
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[center_34%]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, var(--color-bg-base), rgba(10,10,15,.5) 30%, rgba(10,10,15,.6) 70%, var(--color-bg-base)), radial-gradient(60% 60% at 50% 50%, transparent, rgba(10,10,15,.5))",
        }}
      />
      <div className="relative z-10 max-w-2xl">
        <p className="text-balance font-display text-2xl italic leading-snug text-text-base drop-shadow-[0_2px_20px_rgba(0,0,0,.8)] sm:text-3xl">
          {cinematic.quote}
        </p>
        <p className="mt-5 text-xs font-semibold uppercase tracking-[0.28em] text-accent-gold/70">
          {cinematic.label}
        </p>
      </div>
    </section>
  );
}
