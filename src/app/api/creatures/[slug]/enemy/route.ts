import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { HttpError, requireApiUser, withApi } from "@/lib/api/route-helpers";
import { getKindUpdatedAt } from "@/lib/db/queries/system-data";
import { getUserPreferences } from "@/lib/db/queries/users";
import { LocaleSchema } from "@/lib/schemas/preferences";
import { CREATURES_KIND } from "@/lib/schemas/system-data";
import { localizeCreature } from "@/lib/domain/creatures";
import { creatureRevision, creatureToEnemyTemplate, enemyText } from "@/lib/session/enemy-template";
import { loadCreatures } from "@/systems/load";

type Params = { params: Promise<{ slug: string }> };

const QuerySchema = z.object({
  count: z.coerce.number().int().min(1).max(100).catch(1),
  lang: LocaleSchema.optional().catch(undefined),
});

// A bestiary creature as the fields of an enemy template, the same as the
// session editor makes them (the MCP adds creatures to encounters with it, so
// the two cannot make different enemies). `count` is how many of the creature
// the encounter will have (the swarm line); `creatureRev` is the revision of
// the creature's stat row and `templateAt` when the bestiary last changed, for
// the copies to remember. The labels (the role is the
// threat tier's name) and the creature's own texts (its name, traits; English
// where one is missing) are in `lang`, else the caller's chosen
// language, else English, as in the session editor: a DM who reads Swedish
// gets Swedish copies through the MCP too.
export const GET = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const { slug } = await params;
  const query = QuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams));
  const { count } = query;
  const lang = query.lang ?? (await getUserPreferences(user.id))?.locale ?? "en";
  const [data, templateAt] = await Promise.all([loadCreatures(), getKindUpdatedAt(CREATURES_KIND)]);
  const creature = data.creatures.find((c) => c.slug === slug);
  if (!creature) throw new HttpError(404, `No creature with the slug "${slug}"`);
  return NextResponse.json({
    creature: creature.slug,
    name: localizeCreature(creature, lang, data).name,
    template: creatureToEnemyTemplate(creature, data, enemyText(lang), { count }),
    creatureRev: creatureRevision(creature),
    templateAt,
  });
});
