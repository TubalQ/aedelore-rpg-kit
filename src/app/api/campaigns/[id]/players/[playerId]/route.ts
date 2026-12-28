import { NextRequest, NextResponse } from "next/server";
import { apiAuth as auth } from "@/lib/auth/api-auth";
import { RemovePlayerQuerySchema } from "@/lib/schemas/campaign";
import { removePlayer } from "@/lib/db/queries/campaigns";
import { withApi, parseId, codedError, validationError } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string; playerId: string }> };

// ?newCode=1 also gives the campaign a new code (the app's remove dialog).
// Without it the code stays, which is what the MCP's kick_player gets.
export const DELETE = withApi(async (
  req: NextRequest,
  { params }: Params,
): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id, playerId } = await params;
  const query = RemovePlayerQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!query.success) throw validationError(query.error);
  const removed = await removePlayer(parseId(id), playerId, session.user.id, { newCode: query.data.newCode });
  if (!removed) {
    return codedError(404, "campaignOrPlayerNotFound");
  }

  return NextResponse.json({ success: true });
});
