import { CharacterNameSchema } from "@/lib/schemas/character";
import type { TranslationKey } from "@/lib/i18n";

// What is wrong with a character name typed in a rename field, checked with
// the same schema the API validates with, so the field and the server agree.

/** The longest name the schema accepts (for the field's maxLength). */
export const CHARACTER_NAME_MAX = CharacterNameSchema.maxLength ?? undefined;

export type NameProblem = { key: TranslationKey; vars?: Record<string, number> };

/** Why the API would refuse this name, as a text key, or null when it accepts it. */
export function characterNameProblem(name: string): NameProblem | null {
  const parsed = CharacterNameSchema.safeParse(name);
  if (parsed.success) return null;
  const issue = parsed.error.issues[0];
  if (issue.code === "too_small") return { key: "character.enterName" };
  if (issue.code === "too_big") return { key: "character.nameTooLong", vars: { max: Number(issue.maximum) } };
  return { key: "character.reservedName" };
}
