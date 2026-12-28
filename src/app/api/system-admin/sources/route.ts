import { NextRequest, NextResponse } from "next/server";
import { HttpError, requireApiUser, withApi } from "@/lib/api/route-helpers";
import { kindSources } from "@/systems/load";

export const dynamic = "force-dynamic";

// Where the game reads each kind of the game system from: its row in
// system_data, or the bundled seed when there is no row, the row fails its
// schema or the database cannot be read. Only for the admin, whose editor
// shows the kinds that play on the seed.
export const GET = withApi(async (_req: NextRequest): Promise<NextResponse> => {
  const user = await requireApiUser();
  if (!user.isAdmin) throw new HttpError(403, "Forbidden");
  return NextResponse.json({ kinds: await kindSources() });
});
