"use client";

import type { CharacterData } from "@/lib/schemas/character";
import type { AttributeDmAdjust } from "@/hooks/useAttributePoints";
import { AttributesSection } from "./sections/attributes";
import { SpellsSection } from "./sections/spells";
import { EquipmentSection } from "./sections/equipment";
import { DiceRoller } from "./sections/dice-roller";
import { TransformsSection } from "./sections/transforms";

interface CombatTabProps {
  characterId: number;
  data: CharacterData;
  attributesLocked: boolean;
  abilitiesLocked: boolean;
  xpPointsAvailable: number;
  dmAdjust: AttributeDmAdjust | undefined;
  /** The equipment pickers pick freely; else the character wears what it owns. */
  freePick: boolean;
  onChange: (partial: Partial<CharacterData>) => void;
  onImmediate: (partial: Partial<CharacterData>) => void;
}

/** Sheet I: attributes, dice, spells, equipment and transforms. */
export function CombatTab({ characterId, data, attributesLocked, abilitiesLocked, xpPointsAvailable, dmAdjust, freePick, onChange, onImmediate }: CombatTabProps) {
  return (
    <div className="pt-6 flex flex-col gap-7 min-w-0">
      <AttributesSection
        characterId={characterId}
        data={data}
        locked={attributesLocked}
        xpPointsAvailable={xpPointsAvailable}
        onChange={onChange}
        dmAdjust={dmAdjust}
      />
      <DiceRoller />
      <SpellsSection data={data} locked={abilitiesLocked} onChange={onImmediate} />
      <EquipmentSection data={data} freePick={freePick} onChange={onImmediate} />
      <TransformsSection data={data} onChange={onImmediate} />
    </div>
  );
}
