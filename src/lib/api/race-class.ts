import { computeStartingEquipment, computeStartingStats, type StartingGear } from "@/lib/domain/starting-data";
import { RACE_NAMES } from "@/lib/domain/races";
import { CHOOSABLE_CLASS_NAMES, CLASS_NAMES } from "@/lib/domain/classes";
import { CHOOSABLE_RELIGION_NAMES, RELIGION_NAMES } from "@/lib/domain/religions";
import type { ApplyRaceClassInput, CharacterData } from "@/lib/schemas/character";
import { CodedHttpError } from "@/lib/api/http-error";
import { retiredChoice, type RetiredChoice } from "@/lib/domain/retired-choice";

/**
 * The sheet data race, class and religion give: the choice itself plus the
 * starting stats and equipment, from the same domain functions the wizard and
 * the MCP use. Checked against the live game data (withApi made it active);
 * an unknown name is a 400
 * that lists the valid ones. A retired class or religion is a name the
 * game knows, so it passes here: a character that has it may get its starting
 * set again. The valid list names only what a new choice may pick; creating a
 * character refuses a retired one (assertNoRetiredChoice), and updateCharacter a
 * change into one. One place for the race-class route and for
 * creating a finished character.
 */
export async function raceClassData(input: ApplyRaceClassInput): Promise<Record<string, unknown>> {
  const { data, gear, purse } = await raceClassChoice(input);
  return { ...data, ...purse, ...gear };
}

/** A new sheet's purse: the starting gold, and no silver or copper. */
type Purse = Pick<CharacterData, "gold" | "silver" | "copper">;

/**
 * The choice and its starting stats (`data`), and apart from them the
 * starting gear (`gear`) and the starting purse (`purse`): on an existing
 * character the route puts the gear on in place of the old choice's
 * (gearForNewChoice), so a change of class never leaves the old starting set
 * with it too, and the server changes the gold by the difference in starting
 * gold (goldForNewChoice) instead of writing the purse. A new sheet gets both.
 */
export async function raceClassChoice(input: ApplyRaceClassInput): Promise<{ data: Record<string, unknown>; gear: StartingGear; purse: Purse }> {
  if (!RACE_NAMES.includes(input.race)) {
    throw new CodedHttpError(400, "unknownRace", { name: input.race }, { valid: [...RACE_NAMES] });
  }
  if (!CLASS_NAMES.includes(input.class)) {
    throw new CodedHttpError(400, "unknownClass", { name: input.class }, { valid: [...CHOOSABLE_CLASS_NAMES] });
  }
  if (input.religion && !RELIGION_NAMES.includes(input.religion)) {
    throw new CodedHttpError(400, "unknownReligion", { name: input.religion }, { valid: [...CHOOSABLE_RELIGION_NAMES] });
  }
  const { gold = 0, silver = 0, copper = 0, ...stats } = computeStartingStats(input.race, input.class, input.religion);
  return {
    data: {
      race: input.race,
      class: input.class,
      ...(input.religion ? { religion: input.religion } : {}),
      ...stats,
      spells: [],
    },
    gear: computeStartingEquipment(input.class, input.race),
    purse: { gold, silver, copper },
  };
}

/**
 * The 400 for a retired class or religion: the code with the name
 * only, and no field, so the sheet's autosave drops the whole save (the
 * choice with the starting stats and gear that came with it) instead of
 * retrying it without the class.
 */
export function retiredChoiceError(refused: RetiredChoice): CodedHttpError {
  return new CodedHttpError(400, refused.kind === "class" ? "retiredClass" : "retiredReligion", { name: refused.name });
}

/** A new character's data may not take up a retired class or religion. */
export function assertNoRetiredChoice(initial: Readonly<Record<string, unknown>>): void {
  const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
  const refused = retiredChoice({ class: text(initial.class), religion: text(initial.religion) }, { class: null, religion: null });
  if (refused) throw retiredChoiceError(refused);
}
