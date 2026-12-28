"use client";

import { useState } from "react";
import { errorMessage } from "@/lib/api/error-message";
import type { CharacterData } from "@/lib/schemas/character";
import { ATTRIBUTE_NAMES } from "@/lib/domain/attributes";
import { useAttributePoints, type AttributeDmAdjust } from "@/hooks/useAttributePoints";
import { RuleHead } from "../rule-head";
import { useT } from "@/lib/i18n";
import { AttributesHeadControls } from "./attributes-head-controls";
import { AttributeCard } from "./attribute-card";

interface AttributesProps {
  characterId: number;
  data: CharacterData;
  locked: boolean;
  /** Attribute points purchasable with available XP (floor(availableXp / 10)). */
  xpPointsAvailable: number;
  /** Only the stats that changed: `{ attributes: { Strength: 2 } }`. */
  onChange: (partial: Partial<CharacterData>) => void;
  /**
   * The campaign's DM on a player's sheet: each "+"/"-" raises or lowers the
   * stat by one on the server, with no cap and no point budget.
   */
  dmAdjust?: AttributeDmAdjust;
}

export function AttributesSection({ characterId, data, locked, xpPointsAvailable, onChange, dmAdjust }: AttributesProps) {
  const { t } = useT();
  const [expanded, setExpanded] = useState<string | null>(null);
  const points = useAttributePoints({ characterId, data, locked, xpPointsAvailable, onChange, dmAdjust });

  return (
    <section className="rounded-lg border border-border bg-bg-surface p-4 space-y-4">
      <RuleHead
        label={t("attributes.title")}
        right={<AttributesHeadControls points={points} locked={locked} xpPointsAvailable={xpPointsAvailable} isDm={!!dmAdjust} />}
      />

      {points.spendMode && (
        <p className="text-xs text-accent-gold/80">
          {t("attributes.spendHint", { cost: points.xpPerPoint })}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {ATTRIBUTE_NAMES.map((attr) => (
          <AttributeCard
            key={attr}
            attr={attr}
            data={data}
            points={points}
            isExpanded={expanded === attr}
            onToggle={() => setExpanded(expanded === attr ? null : attr)}
          />
        ))}
      </div>

      {points.spendXp.isError && (
        <p className="text-xs text-accent-red">
          {errorMessage(points.spendXp.error)}
        </p>
      )}
    </section>
  );
}
