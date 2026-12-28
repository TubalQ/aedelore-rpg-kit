"use client";

import { useMemo } from "react";
import { useT } from "@/lib/i18n";
import { StashEnemySchema, type StashEnemy } from "@/lib/schemas/stash";
import { creatureSource, enemyText, type EnemyTextContext, type SourceLookup } from "@/lib/session/enemy-template";
import { useStash } from "@/hooks/useStash";
import { useCreatures, type CreaturesData } from "@/hooks/useCreatures";

/** A campaign enemy template as the session editor uses it. */
export type EnemyTemplateEntry = { id: number; updatedAt: string; data: StashEnemy };

/**
 * Where enemies come from in the session editor: the campaign's enemy
 * templates in the stash and the system's bestiary (null until loaded, and
 * with no creatures in a system without one), with the lookup that tells a
 * planned encounter which sources changed.
 */
export function useEnemySources(campaignId: number): {
  templates: EnemyTemplateEntry[];
  bestiary: CreaturesData | null;
  text: EnemyTextContext;
  lookup: SourceLookup;
  loading: boolean;
} {
  const { locale } = useT();
  const stash = useStash(campaignId);
  const creatures = useCreatures();
  const loading = stash.isLoading || creatures.isLoading;
  return useMemo(() => {
    const templates = (stash.data ?? []).flatMap((e): EnemyTemplateEntry[] => {
      if (e.kind !== "enemy") return [];
      const parsed = StashEnemySchema.safeParse(e.data);
      return parsed.success ? [{ id: e.id, updatedAt: e.updatedAt, data: parsed.data }] : [];
    });
    const bestiary = creatures.data ?? null;
    const text: EnemyTextContext = enemyText(locale);
    const lookup: SourceLookup = {
      template: (id) => templates.find((x) => x.id === id) ?? null,
      creature: (slug, count) => {
        const creature = bestiary?.creatures.find((c) => c.slug === slug);
        return creature && bestiary ? creatureSource(creature, bestiary, locale, count) : null;
      },
      creaturesAt: bestiary?.updatedAt ?? null,
    };
    return { templates, bestiary, text, lookup, loading };
  }, [stash.data, creatures.data, locale, loading]);
}
