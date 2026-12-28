import type { Race } from "@/lib/domain/races";
import type { CharacterClass } from "@/lib/domain/classes";
import type { Religion } from "@/lib/domain/religions";
import { isReservedCharacterName } from "@/lib/schemas/visibility";
import { JOIN_PATH, joinPath } from "@/lib/campaign/invite";

export type WizardStep = "name" | "race-class" | "done";
export const WIZARD_STEPS: WizardStep[] = ["name", "race-class", "done"];

/**
 * Where the wizard goes back to when it was started from a campaign page, and
 * that campaign's id. Only in-app campaign pages are accepted as a return target.
 */
export function campaignReturn(returnToParam: string | null): { returnTo: string | null; campaignId: number | null } {
  const returnTo = returnToParam?.startsWith("/campaigns") ? returnToParam : null;
  const campaignMatch = returnTo?.match(/^\/campaigns\/(\d+)/);
  return { returnTo, campaignId: campaignMatch ? Number(campaignMatch[1]) : null };
}

/**
 * Where "Back to campaign" goes once the character is created. Back on the
 * join page the new character is picked to bring along, with the code
 * the player came with; any other page is returned to as it was.
 */
export function returnAfterCreate(returnTo: string, characterId: number | null): string {
  if (characterId === null) return returnTo;
  const target = new URL(returnTo, "http://app.invalid");
  if (target.pathname !== JOIN_PATH) return returnTo;
  return joinPath(target.searchParams.get("code") ?? undefined, characterId);
}

/** Why the name step refuses the name, or null when it may go on. */
export function nameStepError(name: string): "character.enterName" | "character.reservedName" | null {
  if (!name.trim()) return "character.enterName";
  if (isReservedCharacterName(name)) return "character.reservedName";
  return null;
}

export interface WizardRaceClass {
  race: Race;
  class: CharacterClass;
  religion?: Religion;
}

/** Race and class are required, religion is optional: null until both are picked. */
export function wizardRaceClass(race: string, cls: string, religion: string): WizardRaceClass | null {
  if (!race || !cls) return null;
  return {
    race: race as Race,
    class: cls as CharacterClass,
    ...(religion ? { religion: religion as Religion } : {}),
  };
}
