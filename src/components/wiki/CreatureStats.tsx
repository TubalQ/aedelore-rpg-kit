import type { Locale } from "@/lib/schemas/preferences";
import type { Bestiary, Creature } from "@/lib/schemas/system-data";
import { creatureLevelLabel, findMorale, findTier, localizeCreature, signed } from "@/lib/domain/creatures";
import { T } from "@/components/ui/t";

// A bestiary page's stat row, read from the creatures kind of the game data
// (the page's HTML holds none of it). Server component: the labels are
// rendered in the reader's language by <T>, and the tier, the morale and the
// creature's own texts (name, armor, attacks, traits, victory) in `locale`,
// the reader's language as the server knows it. The row is tagged with that
// language: it sits in the page's text, which may be in the other one. The four
// reactions are a creature's own values, set per tier in the creatures kind
// and read by no attribute, so their names are UI text like Dodge and Parry.

function Row({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_1fr] gap-2 py-1">
      <dt className="text-text-muted">{label}</dt>
      <dd className="text-text-base">{children}</dd>
    </div>
  );
}

export function CreatureStats({ creature: stored, data, locale = "en" }: { creature: Creature; data: Bestiary; locale?: Locale }) {
  const creature = localizeCreature(stored, locale, data);
  const tier = (id: string): string => creatureLevelLabel(findTier(data, id), id, locale, data);
  const r = creature.reactions;

  return (
    <section
      lang={locale}
      aria-label={creature.name}
      data-creature-stats={creature.slug}
      className="my-6 rounded-lg border border-accent-gold/30 bg-bg-surface p-4 text-sm"
    >
      <p className="mb-2 font-display text-lg text-accent-gold">
        <T k="creature.stats" />
      </p>
      <dl className="divide-y divide-border">
        <Row label={<T k="creature.tier" />}>{tier(creature.tier)}</Row>
        {creature.swarmTier && (
          <Row label={data.swarmSize === null ? <T k="creature.swarm" /> : <T k="creature.swarmTier" vars={{ n: data.swarmSize }} />}>{tier(creature.swarmTier)}</Row>
        )}
        <Row label={<T k="creature.hp" />}>{creature.hp ?? <T k="creature.noHp" />}</Row>
        <Row label={<T k="creature.armor" />}>
          {creature.armor ? `${creature.armor.name} (${creature.armor.hp})` : <T k="creature.none" />}
        </Row>
        <Row label={<T k="creature.reactions" />}>
          <T k="creature.dodge" /> {signed(r.dodge)} · <T k="creature.parry" /> {signed(r.parry)} · <T k="creature.toughness" />{" "}
          {signed(r.toughness)} · <T k="creature.block" /> {r.block === null ? <T k="creature.noShield" /> : signed(r.block)}
        </Row>
        <Row label={<T k="creature.morale" />}>{creatureLevelLabel(findMorale(data, creature.morale), creature.morale, locale, data)}</Row>
        {creature.attacks.length > 0 && (
          <Row label={<T k="creature.attacks" />}>
            <ul className="space-y-1">
              {creature.attacks.map((a, i) => (
                <li key={i}>
                  <span className="font-semibold">{a.name}</span> {signed(a.atk)}, {a.damage}
                  {a.range !== null && (
                    <>
                      , <T k="creature.range" vars={{ n: a.range }} />
                    </>
                  )}
                  {a.note && <span className="block text-text-muted">{a.note}</span>}
                </li>
              ))}
            </ul>
          </Row>
        )}
        {creature.traits.length > 0 && (
          <Row label={<T k="creature.traits" />}>
            <ul className="list-disc space-y-1 pl-4">
              {creature.traits.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          </Row>
        )}
        {creature.victory && <Row label={<T k="creature.victory" />}>{creature.victory}</Row>}
      </dl>
    </section>
  );
}
