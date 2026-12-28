import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiAuth as auth } from "@/lib/auth/api-auth";
import { liftExclusion } from "@/lib/db/queries/campaigns";
import { withApi, parseId, codedError } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string; playerId: string }> };

/** Lift an exclusion: the player can join again with the share code. */
export const DELETE = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id, playerId } = await params;
  const player = z.string().uuid().safeParse(playerId);
  if (!player.success) {
    return codedError(404, "campaignOrPlayerNotFound");
  }
  const lifted = await liftExclusion(parseId(id), player.data, session.user.id);
  if (!lifted) {
    return codedError(404, "campaignOrPlayerNotFound");
  }
  return NextResponse.json({ success: true });
});
