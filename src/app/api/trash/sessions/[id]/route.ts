import { NextRequest, NextResponse } from "next/server";
import { apiAuth as auth, sessionAuth } from "@/lib/auth/api-auth";
import { restoreSession, permanentDeleteSession, trashedSessionCampaign } from "@/lib/db/queries/sessions";
import { assertRestoreUnderCount } from "@/lib/api/limits";
import { withApi, parseId, codedError } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

export const POST = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id } = await params;
  const sessionId = parseId(id);
  // The restored session must fit under its campaign's limit, or
  // trash, create and restore would pass it.
  const campaignId = await trashedSessionCampaign(sessionId, session.user.id);
  if (campaignId === null) {
    return codedError(404, "notFound");
  }
  await assertRestoreUnderCount("sessions", campaignId);
  const result = await restoreSession(sessionId, session.user.id);
  if (!result) {
    return codedError(404, "notFound");
  }
  return NextResponse.json(result);
});

export const DELETE = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  // Emptying the trash for good is the browser session's alone, never an MCP token's.
  const session = await sessionAuth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id } = await params;
  const result = await permanentDeleteSession(parseId(id), session.user.id);
  if (!result) {
    return codedError(404, "notFound");
  }
  return new NextResponse(null, { status: 204 });
});
