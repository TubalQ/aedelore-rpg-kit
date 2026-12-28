"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { useT } from "@/lib/i18n";
import type { EncounterEnemy } from "@/lib/schemas/session";
import { creatureLevelLabel, findTier, localizeCreature } from "@/lib/domain/creatures";
import { enemiesFromCreature, enemyFromTemplate } from "@/lib/session/enemy-template";
import { useEnemySources } from "@/hooks/useEnemySources";
import { cn } from "@/lib/utils/cn";
import { PlanDialog } from "./plan-dialog";

type Source = "stash" | "bestiary";
const MAX_COUNT = 20;

interface EnemyPickDialogProps {
  campaignId: number;
  encounterName: string;
  /** The encounter's enemies now: new copies are numbered after them. */
  existing: EncounterEnemy[];
  onAdd: (enemies: EncounterEnemy[]) => void;
  onClose: () => void;
}

/**
 * "From the stash/bestiary": copies of a campaign enemy template or a
 * bestiary creature, as many as asked for, into the encounter. They go into
 * the editor's own copy of the session and are saved with it. The bestiary is
 * left out when the system has no creatures.
 */
export function EnemyPickDialog({ campaignId, encounterName, existing, onAdd, onClose }: EnemyPickDialogProps) {
  const { t, locale } = useT();
  const { templates, bestiary, text, loading } = useEnemySources(campaignId);
  const hasBestiary = (bestiary?.creatures.length ?? 0) > 0;
  const [source, setSource] = useState<Source>("stash");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [count, setCount] = useState(1);
  const q = query.trim().toLowerCase();
  const tab = source === "bestiary" && hasBestiary ? "bestiary" : "stash";

  const rows =
    tab === "stash"
      ? templates.map((tpl) => ({
          key: `t${tpl.id}`,
          name: tpl.data.name,
          words: [tpl.data.name],
          meta: [tpl.data.role, tpl.data.maxHp ? `${tpl.data.maxHp} HP` : ""],
        }))
      : (bestiary?.creatures ?? []).map((c) => ({
          key: `c${c.slug}`,
          name: localizeCreature(c, locale, bestiary ?? {}).name,
          // Found by the name shown, the English and Swedish ones and its slug, whichever language the DM types in.
          words: [localizeCreature(c, locale, bestiary ?? {}).name, c.name, c.nameSv ?? "", c.slug],
          meta: [creatureLevelLabel(findTier(bestiary ?? { tiers: [] }, c.tier), c.tier, locale, bestiary ?? {}), c.hp !== null ? `${c.hp} HP` : ""],
        }))
          // In the order of the names shown, so a Swedish list is in Swedish order.
          .sort((a, b) => a.name.localeCompare(b.name, locale));
  const shown = rows.filter((r) => !q || r.words.some((w) => w.toLowerCase().includes(q)));

  function add() {
    if (!picked) return;
    const n = Math.min(MAX_COUNT, Math.max(1, count));
    if (picked.startsWith("t")) {
      const tpl = templates.find((x) => `t${x.id}` === picked);
      if (tpl) onAdd(enemyFromTemplate(tpl.data, { count: n, existing, source: { templateId: tpl.id, templateAt: tpl.updatedAt } }));
      return;
    }
    const creature = bestiary?.creatures.find((c) => `c${c.slug}` === picked);
    if (creature && bestiary) onAdd(enemiesFromCreature(creature, bestiary, text, { count: n, existing, at: bestiary.updatedAt }));
  }

  const tabClass = (s: Source) =>
    cn("min-h-10 flex-1 rounded-md text-sm transition-colors", tab === s ? "bg-bg-elevated font-medium text-text-base" : "text-text-muted hover:text-text-base");

  return (
    <PlanDialog title={t("plan.enemyPickTitle")} subtitle={encounterName ? t("plan.enemyPickInto", { name: encounterName }) : undefined} onClose={onClose}>
      {hasBestiary && (
        <div className="flex gap-1 rounded-lg border border-border bg-bg-base p-1" role="group" aria-label={t("plan.enemyPickTitle")}>
          {(["stash", "bestiary"] as const).map((s) => (
            <button key={s} type="button" aria-pressed={tab === s} onClick={() => { setSource(s); setPicked(null); }} className={tabClass(s)}>
              {t(s === "stash" ? "plan.enemySourceStash" : "plan.enemySourceBestiary")}
            </button>
          ))}
        </div>
      )}
      <label className="relative">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-faint" aria-hidden="true" />
        <input type="search" data-autofocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t(tab === "bestiary" ? "plan.searchBestiary" : "stash.search")} aria-label={t(tab === "bestiary" ? "plan.searchBestiary" : "stash.search")}
          className="min-h-11 w-full rounded-lg border border-border bg-bg-base pl-9 pr-3 text-sm text-text-base focus:border-accent-gold focus:outline-none" />
      </label>
      <ul className="-mx-2 flex min-h-0 flex-col overflow-y-auto">
        {loading && <li className="px-2 py-4 text-sm text-text-faint">{t("common.loading")}</li>}
        {!loading && rows.length === 0 && <li className="px-2 py-4 text-sm text-text-faint">{t("plan.enemyNoTemplates")}</li>}
        {!loading && rows.length > 0 && shown.length === 0 && <li className="px-2 py-4 text-sm text-text-faint">{t("stash.noMatch")}</li>}
        {shown.map((r) => (
          <li key={r.key}>
            <button type="button" aria-pressed={picked === r.key} onClick={() => setPicked(r.key)}
              className={cn("flex min-h-12 w-full items-center gap-3 rounded-lg px-2 text-left hover:bg-bg-elevated", picked === r.key && "bg-bg-elevated ring-1 ring-accent-red/50")}>
              <span className="min-w-0 flex-1 truncate text-sm text-text-base">{r.name}</span>
              <span className="shrink-0 text-xs text-text-faint">{r.meta.filter(Boolean).join(" · ")}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-end gap-3 border-t border-border pt-3">
        <label className="flex flex-col gap-1 text-xs text-text-muted">
          {t("plan.enemyCount")}
          <input type="number" min={1} max={MAX_COUNT} inputMode="numeric" value={count}
            onChange={(e) => setCount(Math.min(MAX_COUNT, Math.max(1, Math.trunc(Number(e.target.value) || 1))))}
            className="min-h-11 w-20 rounded-lg border border-border bg-bg-base px-3 text-sm text-text-base focus:border-accent-gold focus:outline-none" />
        </label>
        <button type="button" disabled={!picked} onClick={add}
          className="min-h-11 rounded-lg bg-accent-gold px-4 text-sm font-semibold text-bg-base hover:bg-accent-gold/85 disabled:opacity-50">
          {t("plan.enemyAdd")}
        </button>
      </div>
    </PlanDialog>
  );
}
