"use client";

import { useDmCharacterControl } from "@/hooks/useCampaigns";
import type { AttributeDmAdjust } from "@/hooks/useAttributePoints";
import { LOCK_FIELD, type DmLock } from "@/components/character/sections/progression";
import type { VoidDmAdjust } from "@/components/character/void-vital";

export interface SheetDmControls {
  dmLock?: DmLock;
  voidAdjust?: VoidDmAdjust;
  dmAdjust?: AttributeDmAdjust;
}

/**
 * The campaign's DM on a player's sheet changes locks, Void corruption and
 * stats through the DM control endpoint. Nothing for anyone else.
 */
export function useSheetDmControls(characterId: number, campaignId: number | null, name: string, active: boolean): SheetDmControls {
  const dmControl = useDmCharacterControl(campaignId ?? 0);
  if (!active) return {};
  const pending = dmControl.isPending;
  return {
    dmLock: {
      onSetLock: (step, locked) => dmControl.mutate({ action: "setLocks", characterId, [LOCK_FIELD[step]]: locked }),
      pending,
    },
    voidAdjust: {
      onAdjust: (delta) => dmControl.mutate({ action: "setVoidCorruption", characterId, delta }),
      onRelease: () => dmControl.mutate({ action: "releaseVoidCorruption", characterId }),
      name,
      pending,
    },
    dmAdjust: {
      onAdjust: (map, stat, delta) => dmControl.mutate({ action: "adjustStats", characterId, [map]: { [stat]: delta } }),
      pending,
    },
  };
}
