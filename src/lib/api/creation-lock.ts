import { CodedHttpError } from "@/lib/api/http-error";
import { creationLockRefusal } from "@/lib/character/creation-budget";
import type { LockGuard } from "@/lib/db/queries/characters";
import { ATTRIBUTES, getFreePointsTotal, getMaxPointsPerField } from "@/lib/domain/attributes";
import { CLASSES } from "@/lib/domain/classes";
import { tAttr, tSkill } from "@/lib/i18n/game-terms";
import { CharacterDataSchema, type LockStep } from "@/lib/schemas/character";

/**
 * The owner's lock of a creation step, checked against the live game data
 * (withApi made it active):
 * the creation budget and the per-field cap for the points step, the class's
 * slots for the abilities step. A refusal is a 400 with a code that says
 * which. The DM's locks go through the control endpoint and are not checked.
 */
export async function creationLockGuard(step: LockStep): Promise<LockGuard> {
  return (current) => {
    const data = CharacterDataSchema.parse(current.data ?? {});
    const refusal = creationLockRefusal(
      step,
      {
        attributes: data.attributes,
        skills: data.skills,
        spells: data.spells,
        xpSpent: current.xpSpent,
        inCampaign: current.campaignId != null,
      },
      {
        freePointsTotal: getFreePointsTotal(),
        maxPointsPerField: getMaxPointsPerField(),
        spellSlots: data.class ? CLASSES[data.class]?.spellSlots : undefined,
        statLabel: (map, name) => {
          const label = map === "attributes" && Object.hasOwn(ATTRIBUTES, name) ? tAttr : tSkill;
          return { en: label(name, "en"), sv: label(name, "sv") };
        },
      },
    );
    if (refusal) throw new CodedHttpError(400, refusal.code, refusal.params);
  };
}
