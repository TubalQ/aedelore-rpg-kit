"use client";

import { useState } from "react";
import type { Creature, CreaturesDefinition } from "@/lib/schemas/system-data";
import { creatureBandIssues, findTier } from "@/lib/domain/creatures";
import type { OptionSources } from "./field-input";
import { inputCls } from "./creature-inputs";
import { CreatureRow } from "./creature-row";

const blankCreature = (tier: string, morale: string): Creature => ({
  slug: "",
  name: "New creature",
  tier,
  swarmTier: null,
  hp: null,
  armor: null,
  attacks: [],
  reactions: { dodge: 0, parry: 0, toughness: 0, block: null },
  traits: [],
  morale,
  victory: null,
});

/**
 * The creatures, searchable and filtered by tier or by warnings. Each row
 * opens to its values, with its tier's bands and what falls outside them.
 */
export function CreatureList({
  data,
  sources,
  onChange,
}: {
  data: CreaturesDefinition;
  sources: OptionSources;
  onChange: (creatures: Creature[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [tierFilter, setTierFilter] = useState("");
  const [onlyWarnings, setOnlyWarnings] = useState(false);
  const [open, setOpen] = useState<Set<number>>(new Set());

  const rows = data.creatures.map((c, i) => ({ c, i, issues: creatureBandIssues(c, findTier(data, c.tier)) }));
  const hasWarning = (r: (typeof rows)[number]) => r.issues.some((x) => x.severity === "warning");
  const q = query.trim().toLowerCase();
  const shown = rows.filter(
    (r) =>
      (!q || r.c.name.toLowerCase().includes(q) || !!r.c.nameSv?.toLowerCase().includes(q) || r.c.slug.includes(q)) &&
      (!tierFilter || r.c.tier === tierFilter) && (!onlyWarnings || hasWarning(r)),
  );
  const toggle = (i: number, isOpen: boolean) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (isOpen) next.add(i);
      else next.delete(i);
      return next;
    });

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-display text-accent-gold">Creatures ({data.creatures.length})</h3>
        <span className="text-xs text-accent-gold">{rows.filter(hasWarning).length} with a value outside its tier</span>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs text-text-muted">
        <div className="min-w-0 flex-1">
          <input aria-label="Search creatures" placeholder="Search name (English or Swedish) or slug" className={inputCls} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="min-w-0">
          <select aria-label="Filter by tier" className={inputCls} value={tierFilter} onChange={(e) => setTierFilter(e.target.value)}>
            <option value="">All tiers</option>
            {data.tiers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.labelEn || t.id}
              </option>
            ))}
          </select>
        </div>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={onlyWarnings} onChange={(e) => setOnlyWarnings(e.target.checked)} />
          Only with warnings
        </label>
      </div>
      {shown.map(({ c, i, issues }) => {
        const warnings = issues.filter((x) => x.severity === "warning").length;
        return (
          <details
            key={i}
            data-creature={c.slug}
            className="rounded-lg border border-border bg-bg-surface p-3"
            open={open.has(i)}
            onToggle={(e) => toggle(i, e.currentTarget.open)}
          >
            <summary className="cursor-pointer font-display text-text-base">
              {c.name || "(unnamed)"}
              {c.nameSv?.trim() && <span className="text-text-muted"> / {c.nameSv}</span>}
              <span className="ml-2 text-xs text-text-muted">
                {findTier(data, c.tier)?.labelEn || c.tier} · HP {c.hp ?? "-"}
              </span>
              {warnings > 0 && <span className="ml-2 text-xs text-accent-gold">{warnings} warning(s)</span>}
            </summary>
            {open.has(i) && (
              <>
                <CreatureRow
                  creature={c}
                  tiers={data.tiers}
                  morales={data.morales}
                  swarmSize={data.swarmSize}
                  issues={issues}
                  sources={sources}
                  onChange={(next) => onChange(data.creatures.map((x, j) => (j === i ? next : x)))}
                />
                <button
                  type="button"
                  className="mt-2 text-xs text-text-muted hover:text-accent-red"
                  onClick={() => {
                    setOpen(new Set());
                    onChange(data.creatures.filter((_, j) => j !== i));
                  }}
                >
                  Delete {c.name || "creature"}
                </button>
              </>
            )}
          </details>
        );
      })}
      <button
        type="button"
        className="rounded-md border border-border px-3 py-1.5 text-sm text-text-muted transition-colors hover:border-accent-gold hover:text-accent-gold"
        onClick={() => {
          const next = [...data.creatures, blankCreature(data.tiers[0]?.id ?? "", data.morales[0]?.id ?? "")];
          setOpen(new Set([next.length - 1]));
          setQuery("");
          setTierFilter("");
          setOnlyWarnings(false);
          onChange(next);
        }}
      >
        + Add creature
      </button>
    </section>
  );
}
