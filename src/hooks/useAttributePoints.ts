"use client";

import { useState } from "react";
import type { CharacterData } from "@/lib/schemas/character";
import { getFreePointsTotal, getMaxPointsPerField, getXpPerPoint } from "@/lib/domain/attributes";
import { useSpendXp } from "@/hooks/useCharacters";
import { getRules } from "@/lib/domain/rules";
import {
  NO_DELTAS,
  bumpDelta,
  creationPointsUsed,
  creationStep,
  deltaPoints,
  stepDisabled,
  type Deltas,
  type StatMap,
} from "@/lib/character/attribute-points";

export interface AttributeDmAdjust {
  onAdjust: (map: StatMap, name: string, delta: 1 | -1) => void;
  pending: boolean;
}

export interface StatStepper {
  /** The stat with this spend mode's points on it. */
  value: number;
  minusDisabled: boolean;
  plusDisabled: boolean;
  onMinus: () => void;
  onPlus: () => void;
}

/**
 * The attribute points on the sheet: the creation budget, the XP spend mode,
 * and each stat's "-" and "+" for the player building it, for spend mode and
 * for the campaign's DM.
 */
export function useAttributePoints(opts: {
  characterId: number;
  data: CharacterData;
  locked: boolean;
  xpPointsAvailable: number;
  onChange: (partial: Partial<CharacterData>) => void;
  dmAdjust?: AttributeDmAdjust;
}) {
  const { characterId, data, locked, xpPointsAvailable, onChange, dmAdjust } = opts;

  // Live rules scalars from the active system (DB-backed via SystemProvider).
  const FREE_POINTS_TOTAL = getFreePointsTotal();
  const MAX_POINTS_PER_FIELD = getMaxPointsPerField();
  const XP_PER_POINT = getXpPerPoint();
  const XP_CAP = getRules().maxPointsPerFieldViaXp;

  // XP spend mode: raise attributes/skills past the creation cap, paid with XP.
  const [spendMode, setSpendMode] = useState(false);
  const [deltas, setDeltas] = useState<Deltas>(NO_DELTAS);
  const spendXp = useSpendXp(characterId);

  const values: Record<StatMap, Record<string, number>> = {
    attributes: data.attributes as Record<string, number>,
    skills: data.skills as Record<string, number>,
  };
  const pointsLeft = FREE_POINTS_TOTAL - creationPointsUsed(values.attributes, values.skills);
  const pointsAdded = deltaPoints(deltas);
  const canStartSpend = locked && xpPointsAvailable > 0 && !spendMode;

  function startSpend(): void {
    setDeltas(NO_DELTAS);
    setSpendMode(true);
  }
  function cancelSpend(): void {
    setSpendMode(false);
    setDeltas(NO_DELTAS);
  }
  function confirmSpend(): void {
    if (pointsAdded < 1) return;
    spendXp.mutate(
      { attributes: deltas.attributes, skills: deltas.skills },
      { onSuccess: () => cancelSpend() },
    );
  }

  // Only the changed stat is sent: the others are not written back from this
  // copy, which may be older than the server's (an XP purchase, the DM).
  function setStat(map: StatMap, name: string, value: number): void {
    const next = creationStep(values[map][name] ?? 0, value, MAX_POINTS_PER_FIELD, pointsLeft);
    if (next === null) return;
    onChange({ [map]: { [name]: next } });
  }

  function move(map: StatMap, name: string, value: number, dir: 1 | -1): void {
    if (dmAdjust) dmAdjust.onAdjust(map, name, dir);
    else if (spendMode) {
      // XP raises a stat to the rules' cap at most.
      if (dir === 1 && value >= XP_CAP) return;
      setDeltas((prev) => bumpDelta(prev, map, name, dir, pointsAdded, xpPointsAvailable));
    }
    else setStat(map, name, value + dir);
  }

  function stepper(map: StatMap, name: string): StatStepper {
    const delta = deltas[map][name] ?? 0;
    const value = (values[map][name] ?? 0) + (spendMode ? delta : 0);
    const disabled = stepDisabled({
      dm: !!dmAdjust,
      dmPending: dmAdjust?.pending ?? false,
      spendMode,
      locked,
      value,
      delta,
      cap: MAX_POINTS_PER_FIELD,
      xpCap: XP_CAP,
      pointsLeft,
      pointsAdded,
      xpPointsAvailable,
    });
    return {
      value,
      minusDisabled: disabled.minus,
      plusDisabled: disabled.plus,
      onMinus: () => move(map, name, value, -1),
      onPlus: () => move(map, name, value, 1),
    };
  }

  return {
    freePointsTotal: FREE_POINTS_TOTAL,
    xpPerPoint: XP_PER_POINT,
    pointsLeft,
    pointsAdded,
    spendMode,
    canStartSpend,
    spendXp,
    startSpend,
    cancelSpend,
    confirmSpend,
    stepper,
  };
}

export type AttributePoints = ReturnType<typeof useAttributePoints>;
