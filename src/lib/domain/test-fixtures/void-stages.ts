// Test fixture for the Void corruption meter: four stages with every text in
// English and Swedish, and the DM taking over at the last one. The tests of the
// engine, the sheet, the DM panel and the DM endpoint run on these, so they do
// not depend on which game system ships (the public kit has only the example
// system, which has no stages). The game's own stages are tested where its
// seed lives.

import type { VoidStageData } from "@/systems/types";

const stage = (name: string, sv: string, gmTakesOver = false): VoidStageData => ({
  name,
  labelSv: sv,
  labelEn: `The ${name}`,
  description: `${name} description`,
  descriptionSv: `${sv} beskrivning`,
  boon: `${name} boon`,
  boonSv: `${sv} gåva`,
  abilityName: `${name} power`,
  abilityNameSv: `${sv} kraft`,
  ability: `${name} ability`,
  abilitySv: `${sv} förmåga`,
  price: `${name} price`,
  priceSv: `${sv} pris`,
  gmTakesOver,
});

export const VOID_STAGES: readonly VoidStageData[] = [
  stage("First", "Första"),
  stage("Second", "Andra"),
  stage("Third", "Tredje"),
  stage("Last", "Sista", true),
];
