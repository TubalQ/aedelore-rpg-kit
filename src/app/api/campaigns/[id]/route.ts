import { NextRequest, NextResponse } from "next/server";
import { apiAuth as auth, sessionAuth } from "@/lib/auth/api-auth";
import { UpdateCampaignSchema } from "@/lib/schemas/campaign";
import {
  getCampaignById,
  updateCampaign,
  softDeleteCampaign,
} from "@/lib/db/queries/campaigns";
import { withApi, parseId, readJson, codedError, validationError } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

export const GET = withApi(async (
  _req: NextRequest,
  { params }: Params,
): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id } = await params;
  const campaign = await getCampaignById(parseId(id), session.user.id);
  if (!campaign) {
    return codedError(404, "campaignNotFound");
  }

  return NextResponse.json(campaign);
});

export const PUT = withApi(async (
  req: NextRequest,
  { params }: Params,
): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const body = await readJson(req);
  const parsed = UpdateCampaignSchema.safeParse(body);
  if (!parsed.success) {
    throw validationError(parsed.error);
  }

  const { id } = await params;
  const updated = await updateCampaign(parseId(id), session.user.id, parsed.data);
  if (!updated) {
    return codedError(404, "campaignNotFound");
  }

  return NextResponse.json(updated);
});

export const DELETE = withApi(async (
  _req: NextRequest,
  { params }: Params,
): Promise<NextResponse> => {
  // Deleting a whole campaign is the browser session's alone, never an MCP token's.
  const session = await sessionAuth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id } = await params;
  const deleted = await softDeleteCampaign(parseId(id), session.user.id);
  if (!deleted) {
    return codedError(404, "campaignNotFound");
  }

  return NextResponse.json({ success: true });
});
