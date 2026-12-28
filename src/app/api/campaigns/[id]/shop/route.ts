import { randomInt } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { DmShopSchema } from "@/lib/schemas/shop";
import { dmSetShop, getShopState } from "@/lib/db/queries/shop";
import { CodedHttpError, parseBody, parseId, requireApiUser, withApi } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

// The campaign's shop: whether it is open and its size, for the DM and
// the players, and a catalog size's visit (its stock, merchant and haggles);
// the DM opens a size of the game's catalog or closes it, rolls the stock
// again, or renames the visit's merchant. The server rolls the stock. The
// purchases are /api/characters/{id}/shop, the DM's log /api/campaigns/{id}/shop/log.

export const GET = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const campaignId = parseId((await params).id);
  const state = await getShopState(campaignId, user.id);
  if (!state) throw new CodedHttpError(404, "notFound");
  return NextResponse.json(state);
});

export const POST = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const campaignId = parseId((await params).id);
  const input = await parseBody(req, DmShopSchema);
  const state = await dmSetShop(campaignId, user.id, input, randomInt);
  if (!state) throw new CodedHttpError(404, "notFound");
  return NextResponse.json(state);
});
