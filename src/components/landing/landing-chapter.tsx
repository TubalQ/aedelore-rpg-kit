import type { LandingConfig } from "@/systems/types";

/** A chapter of the landing's lore (the world, the ages): numbered verses under a heading. */
export function LandingChapter({ id, chapter }: { id: string; chapter: LandingConfig["world"] }) {
  return (
    <section id={id} className="scroll-mt-14 max-w-3xl mx-auto px-6 py-24">
      <p className="text-xs text-text-faint tracking-widest uppercase mb-2">{chapter.chapter}</p>
      <h2 className="font-display text-3xl text-accent-gold mb-8">{chapter.heading}</h2>
      <div className="space-y-6">
        {chapter.verses.map((v) => (
          <p key={v.num} className="text-text-muted leading-relaxed">
            <span className="text-accent-gold-dim font-display mr-2">{v.num}.</span>
            {v.text}
          </p>
        ))}
      </div>
    </section>
  );
}
