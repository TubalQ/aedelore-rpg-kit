"use client";

import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import { creatures as creaturesRead, NO_CREATURES, type CreaturesDefinition } from "@/lib/schemas/system-data";
import { creatureProblems, withMorales, withTiers } from "@/lib/domain/creatures";
import { FieldInput, type OptionSources } from "./field-input";
import { BandProblems, NullableNumber, TextInput } from "./creature-inputs";
import { TierTable } from "./creature-tiers";
import { CreatureList } from "./creature-list";
import type { Field } from "./specs";

const storedList = z.object({ creatures: z.array(z.unknown()) });

/** The stored value as the loader reads it, and how many stored creatures that reading leaves out. */
function readStored(value: unknown): { data: CreaturesDefinition; readable: boolean; dropped: number } {
  const read = creaturesRead.safeParse(value);
  const stored = storedList.safeParse(value);
  const kept = read.success ? read.data.creatures.length : 0;
  return { data: read.success ? read.data : NO_CREATURES, readable: read.success, dropped: (stored.success ? stored.data.creatures.length : 0) - kept };
}

const moraleFields: Field = {
  key: "morales",
  label: "Morale levels",
  type: "objectlist",
  itemLabel: "morale level",
  fields: [
    { key: "id", label: "ID (stored on the creature)", type: "text" },
    { key: "labelSv", label: "Label (Svenska)", type: "text" },
    { key: "labelEn", label: "Label (English)", type: "text" },
  ],
};

/**
 * The creatures kind: wiki book, rule notes, threat tiers with their bands,
 * morale levels and one row per creature. Every creature shows its tier's
 * bands and a warning where a value falls outside them.
 */
export function CreaturesEditor({
  value,
  onChange,
  onProblems,
  sources,
}: {
  value: unknown;
  onChange: (v: CreaturesDefinition) => void;
  onProblems: (problems: string[]) => void;
  sources: OptionSources;
}) {
  // Read once, as the loader reads the stored value; what cannot be read is
  // said, not hidden. `value` later holds the draft this editor writes.
  const [loaded] = useState(() => readStored(value));
  const [data, setData] = useState<CreaturesDefinition>(loaded.data);

  // Band pairs with only one field filled in, by pair: they block saving.
  const [halfBands, setHalfBands] = useState<Record<string, string>>({});
  const reportBand = useCallback((id: string, problem: string | null) => {
    setHalfBands((prev) => {
      if ((prev[id] ?? null) === problem) return prev;
      const next = { ...prev };
      if (problem === null) delete next[id];
      else next[id] = problem;
      return next;
    });
  }, []);
  // Once a pair has reported, the list follows it; before that the editor
  // says nothing about the stored value, as it did before band pairs.
  const [bandsReported, setBandsReported] = useState(false);
  if (!bandsReported && Object.keys(halfBands).length > 0) setBandsReported(true);
  useEffect(() => {
    if (bandsReported) onProblems([...creatureProblems(data), ...Object.values(halfBands)]);
  }, [bandsReported, halfBands, data, onProblems]);

  const commit = (next: CreaturesDefinition) => {
    setData(next);
    onChange(next);
    onProblems([...creatureProblems(next), ...Object.values(halfBands)]);
  };

  return (
    <BandProblems.Provider value={reportBand}>
      <div className="space-y-5">
      {!loaded.readable && (
        <p className="text-sm text-accent-red" role="alert">The stored value could not be read; saving replaces it with what is shown here.</p>
      )}
      {loaded.dropped > 0 && (
        <p className="text-sm text-accent-red" role="alert">
          {loaded.dropped} stored creature(s) have no slug or name and are not shown; saving leaves them out.
        </p>
      )}
      <section className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-bg-surface p-4">
        <h3 className="col-span-2 font-display text-accent-gold">Wiki</h3>
        <label className="block text-xs text-text-muted">
          Book slug (each creature&apos;s slug is a page in it)
          <TextInput label="Wiki book slug" value={data.wiki.book} onChange={(book) => commit({ ...data, wiki: { ...data.wiki, book } })} />
        </label>
        <label className="block text-xs text-text-muted">
          Stats go after the paragraph with this text
          <TextInput label="Stats after" value={data.wiki.after} onChange={(after) => commit({ ...data, wiki: { ...data.wiki, after } })} />
        </label>
        <label className="col-start-2 block text-xs text-text-muted">
          In a page&apos;s Swedish version, after the paragraph with this text (empty: the English text)
          <TextInput
            label="Stats after (Svenska)"
            value={data.wiki.afterSv ?? ""}
            onChange={(raw) => commit({ ...data, wiki: { ...data.wiki, afterSv: raw.trim() === "" ? undefined : raw } })}
          />
        </label>
      </section>

      <section className="space-y-2 rounded-lg border border-border bg-bg-surface p-4">
        <h3 className="font-display text-accent-gold">Threat tiers</h3>
        <TierTable tiers={data.tiers} onChange={(tiers) => commit(withTiers(data, tiers))} />
        <label className="block max-w-xs text-xs text-text-muted">
          Swarm size: a creature with a swarm tier takes it from this many together (empty: no number)
          <NullableNumber label="Swarm size" value={data.swarmSize} onChange={(swarmSize) => commit({ ...data, swarmSize })} />
        </label>
        <div className="text-xs text-text-muted">
          Rules notes
          <FieldInput
            field={{ key: "notes", label: "Rules notes", type: "stringlist", itemLabel: "note" }}
            value={data.notes}
            sources={sources}
            onChange={(v) => commit({ ...data, notes: Array.isArray(v) ? v.map(String) : [] })}
          />
        </div>
      </section>

      <section className="space-y-2 rounded-lg border border-border bg-bg-surface p-4">
        <h3 className="font-display text-accent-gold">Morale levels</h3>
        <p className="text-xs text-text-faint">Renaming an ID takes the creatures that have it along.</p>
        <FieldInput
          field={moraleFields}
          value={data.morales}
          sources={sources}
          onChange={(v) =>
            commit(
              withMorales(
                data,
                (Array.isArray(v) ? v : []).map((m: Record<string, unknown>) => ({
                  id: String(m.id ?? ""),
                  labelSv: String(m.labelSv ?? ""),
                  labelEn: String(m.labelEn ?? ""),
                })),
              ),
            )
          }
        />
      </section>

      <CreatureList data={data} sources={sources} onChange={(list) => commit({ ...data, creatures: list })} />
      </div>
    </BandProblems.Provider>
  );
}
