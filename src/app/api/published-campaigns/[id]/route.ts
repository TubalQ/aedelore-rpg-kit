import { NextRequest, NextResponse } from "next/server";
import { UpdateCatalogCampaignSchema } from "@/lib/schemas/ready-campaign";
import { updateCatalogCampaign } from "@/lib/db/queries/ready-campaigns";
import { CodedHttpError, parseBody, parseId, requireAdmin, withApi } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

// The status (draft, published) or language of one of the admin's ready
// campaigns. A change reaches later imports only.
export const PATCH = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireAdmin();
  const id = parseId((await params).id);
  const input = await parseBody(req, UpdateCatalogCampaignSchema);
  const updated = await updateCatalogCampaign(id, user.id, input);
  if (!updated) throw new CodedHttpError(404, "readyCampaignNotFound");
  return NextResponse.json(updated);
}, { gameData: false });
