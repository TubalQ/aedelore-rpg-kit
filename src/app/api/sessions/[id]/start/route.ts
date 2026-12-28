import { NextRequest, NextResponse } from "next/server";
import { startSession } from "@/lib/db/queries/sessions";
import { CodedHttpError, parseId, requireApiUser, withApi } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

// "Start session", or the DM opening play mode: a planned session is started
// and its players see it from now on. Starting a started or locked session
// changes nothing. Only the session's DM.
export const POST = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const id = parseId((await params).id);
  const started = await startSession(id, user.id);
  if (started === "catalog") throw new CodedHttpError(409, "campaignInCatalog");
  if (!started) throw new CodedHttpError(404, "sessionNotFound");
  return NextResponse.json({ success: true });
});
