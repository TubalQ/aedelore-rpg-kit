import { NextRequest, NextResponse } from "next/server";
import { CreateCatalogCampaignSchema } from "@/lib/schemas/ready-campaign";
import { listMyCatalogCampaigns, moveToCatalog } from "@/lib/db/queries/ready-campaigns";
import type { CatalogMoveRefusal } from "@/lib/db/shared-ops.mjs";
import type { ApiErrorCode } from "@/lib/api/error-codes";
import { CodedHttpError, parseBody, requireAdmin, withApi } from "@/lib/api/route-helpers";

// Publicerade kampanjer: the admin's own catalog of ready campaigns.

export const GET = withApi(async (_req: NextRequest): Promise<NextResponse> => {
  const user = await requireAdmin();
  return NextResponse.json(await listMyCatalogCampaigns(user.id));
}, { gameData: false });

/** Why a campaign did not move, as the admin reads it. */
const REFUSALS: Record<CatalogMoveRefusal, { status: number; code: ApiErrorCode }> = {
  missing: { status: 404, code: "campaignNotFound" },
  trashed: { status: 404, code: "campaignNotFound" },
  notAdmin: { status: 404, code: "campaignNotFound" },
  already: { status: 409, code: "campaignInCatalog" },
  players: { status: 409, code: "catalogNeedsEmptyCampaign" },
  characters: { status: 409, code: "catalogNeedsEmptyCampaign" },
};

/** One of the admin's campaigns, without players or characters, becomes a draft in the catalog. */
export const POST = withApi(async (req: NextRequest): Promise<NextResponse> => {
  const user = await requireAdmin();
  const { campaignId, lang } = await parseBody(req, CreateCatalogCampaignSchema);
  const moved = await moveToCatalog(campaignId, user.id, lang);
  if ("refused" in moved) {
    const refusal = REFUSALS[moved.refused];
    throw new CodedHttpError(refusal.status, refusal.code);
  }
  return NextResponse.json({ id: moved.id }, { status: 201 });
}, { gameData: false });
