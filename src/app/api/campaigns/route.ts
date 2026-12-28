import { NextRequest, NextResponse } from "next/server";
import { assertUnderCount } from "@/lib/api/limits";
import { apiAuth as auth } from "@/lib/auth/api-auth";
import { CreateCampaignSchema } from "@/lib/schemas/campaign";
import { getCampaignsByUser, createCampaign } from "@/lib/db/queries/campaigns";
import { withApi, readJson, codedError, validationError } from "@/lib/api/route-helpers";

export const GET = withApi(async (): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const rows = await getCampaignsByUser(session.user.id);
  return NextResponse.json(rows);
});

export const POST = withApi(async (req: NextRequest): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const body = await readJson(req);
  const parsed = CreateCampaignSchema.safeParse(body);
  if (!parsed.success) {
    throw validationError(parsed.error);
  }

  await assertUnderCount("campaigns", session.user.id);
  const campaign = await createCampaign(
    session.user.id,
    parsed.data.name,
    parsed.data.description,
  );
  return NextResponse.json(campaign, { status: 201 });
});
