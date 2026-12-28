import { NextRequest, NextResponse } from "next/server";
import { assertUnderCount } from "@/lib/api/limits";
import { apiAuth as auth, sessionAuth } from "@/lib/auth/api-auth";
import { CreateSessionSchema, SessionListQuerySchema } from "@/lib/schemas/session";
import { getSessionsByCampaign, getSessionSummariesByCampaign, createSession } from "@/lib/db/queries/sessions";
import { getCampaignById } from "@/lib/db/queries/campaigns";
import { withApi, parseId, readJsonObject, codedError, validationError } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

// The app's lists ask for ?view=summary (no session data). Without it the
// answer is the whole rows, which the MCP reads. ?ids=3,7 keeps only those
// sessions, for the MCP's campaign overview, which shows a few in full.
export const GET = withApi(async (
  req: NextRequest,
  { params }: Params,
): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id } = await params;
  const campaignId = parseId(id);
  // Only the campaign's DM: anyone else got an empty list with 200, which
  // read as a campaign without sessions, unlike the campaign's other routes.
  if (!(await getCampaignById(campaignId, session.user.id))) {
    return codedError(404, "campaignNotFound");
  }
  const query = SessionListQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!query.success) throw validationError(query.error);
  const sessions =
    query.data.view === "summary"
      ? await getSessionSummariesByCampaign(campaignId, session.user.id, query.data.ids)
      : await getSessionsByCampaign(campaignId, session.user.id, query.data.ids);
  return NextResponse.json(sessions);
});

export const POST = withApi(async (
  req: NextRequest,
  { params }: Params,
): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id } = await params;
  const body = await readJsonObject(req);
  const parsed = CreateSessionSchema.safeParse({ ...body, campaignId: parseId(id) });
  if (!parsed.success) {
    throw validationError(parsed.error);
  }

  await assertUnderCount("sessions", parseId(id));
  // A session the DM creates in the web is planned until they start it; one
  // the MCP creates (a bearer token, no browser session) is started at once,
  // so the players see it as they did before sessions could be planned.
  const fromBrowser = (await sessionAuth()) !== null;
  const created = await createSession(session.user.id, parseId(id), parsed.data, { started: !fromBrowser });
  if (!created) {
    return codedError(404, "campaignNotFound");
  }

  return NextResponse.json(created, { status: 201 });
});
