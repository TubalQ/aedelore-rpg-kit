import { NextResponse } from "next/server";
import { requireApiUser, withApi } from "@/lib/api/route-helpers";
import { getKindUpdatedAt } from "@/lib/db/queries/system-data";
import { CREATURES_KIND } from "@/lib/schemas/system-data";
import { loadCreatures } from "@/systems/load";

// The bestiary's values for the session editor (enemies from the
// bestiary): the creatures kind is kept out of the game system sent to the
// browser, since it is large. `updatedAt` is when the stored kind last
// changed (null while it is the bundled seed): an enemy copied from a creature
// remembers it, so a planned encounter can tell that the bestiary changed.
export const dynamic = "force-dynamic";

export const GET = withApi(async (): Promise<NextResponse> => {
  await requireApiUser();
  const [data, updatedAt] = await Promise.all([loadCreatures(), getKindUpdatedAt(CREATURES_KIND)]);
  return NextResponse.json({
    creatures: data.creatures,
    tiers: data.tiers,
    morales: data.morales,
    swarmSize: data.swarmSize,
    // Every further language: a copy already in an encounter keeps its own when it is updated.
    texts: data.texts,
    updatedAt,
  });
});
