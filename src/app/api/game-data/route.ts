import { NextResponse } from "next/server";
import { loadActiveSystemStrict, loadCreaturesStrict } from "@/systems/load";
import { withApi } from "@/lib/api/route-helpers";
import { withBonusLines } from "@/lib/domain/rule-bonuses";

// Public read-only endpoint that serves the active system's game data (races,
// classes, weapons, ...) in the shape the MCP server consumes. This is the SAME
// reference data shown publicly on the landing page and character creation, so
// it needs no auth (whitelisted in proxy.ts). It replaces the old static
// JSON export pipeline: the MCP server reads this live, so admin edits in
// /system-admin reach the AI tools without regenerating files or restarting MCP.
// When the stored game data cannot be read it answers 503 gameDataUnavailable,
// never the bundled seed: the MCP keeps its copy on a failed fetch, and would
// replace it with the seed on a 200. A kind that has no row yet (a fresh
// database) is still served from the seed.
export const dynamic = "force-dynamic";

export const GET = withApi(async (): Promise<NextResponse> => {
  const [s, { texts: _texts, ...creatures }] = await Promise.all([loadActiveSystemStrict(), loadCreaturesStrict()]);
  return NextResponse.json({
    weapons: {
      weapons: s.weapons.weapons,
      ammunition: s.weapons.ammunition,
      categories: s.weapons.categories ?? [],
    },
    armor: {
      armor: s.armor.armor,
      shields: s.armor.shields,
      baseAc: s.armor.baseAc,
      bodyParts: s.armor.bodyParts,
      wearSlots: s.armor.wearSlots ?? [],
    },
    spells: s.spells,
    // Bonuses as text lines in either stored form, the shape the MCP reads.
    races: withBonusLines(s.races),
    classes: withBonusLines(s.classes),
    religions: withBonusLines(s.religions),
    attributes: {
      attributeNames: s.attributes.attributeNames,
      attributes: s.attributes.attributes,
      skillNames: s.attributes.skillNames,
      skills: s.attributes.skills,
      freePointsTotal: s.attributes.freePointsTotal,
      maxPointsPerField: s.attributes.maxPointsPerField,
      maxThirdEye: s.attributes.maxThirdEye,
      xpPerPoint: s.attributes.xpPerPoint,
    },
    // The stages of the Void corruption meter, in order, and their texts in the
    // languages the stages have no fields for (per language, by the English
    // text): the MCP writes them into a wiki page read in one of them.
    voidCorruption: { stages: s.voidCorruption.stages, texts: s.texts?.voidCorruption },
    // The rules block: the bounds and starting values of the character
    // values (willpower, bleed, weakened, worthiness, the coins (one cap each), food, weapon
    // slots) and how high spending XP raises one attribute or skill.
    rules: s.rules,
    // The potions a character carries: names, effects, starting
    // counts (per class where a class differs) and caps.
    potions: s.potions,
    // The bestiary's values: threat tiers with their bands, morale levels and
    // one stat row per creature (the MCP's creature lookup).
    creatures,
  });
});
