import { NextRequest, NextResponse } from "next/server";
import { StashShopSchema } from "@/lib/schemas/shop";
import { setStashShop } from "@/lib/db/queries/shop";
import { CodedHttpError, parseBody, withApi } from "@/lib/api/route-helpers";
import { requireStashEntry } from "@/lib/api/stash-auth";

type Params = { params: Promise<{ id: string; stashId: string }> };

// The DM sets a piece of DM equipment's price, stock and tick in the custom
// shop. Only the fields sent change, and it works while the shop is open.
// The DM alone: anyone else gets 404, as for every stash route.
export const PATCH = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const p = await params;
  const { campaignId, stashId, userId } = await requireStashEntry(p.id, p.stashId);
  const input = await parseBody(req, StashShopSchema);
  const saved = await setStashShop(campaignId, stashId, userId, input);
  if (!saved) throw new CodedHttpError(404, "stashEntryNotFound");
  return NextResponse.json(saved);
});
