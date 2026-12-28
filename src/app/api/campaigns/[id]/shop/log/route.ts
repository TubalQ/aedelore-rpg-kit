import { NextRequest, NextResponse } from "next/server";
import { clearShopLog, getShopHaggleLog, getShopLog } from "@/lib/db/queries/shop";
import { CodedHttpError, parseId, requireApiUser, withApi } from "@/lib/api/route-helpers";
import { getRules } from "@/lib/domain/rules";
import { formatPrice, shopRules } from "@/lib/domain/shop";

type Params = { params: Promise<{ id: string }> };

// The DM's log of the campaign's shop: who bought, repaired or sold what,
// for how much (in copper, and as the wiki writes prices in `priceText`, so
// a reader such as the MCP needs no coin rates), newest first, and the
// haggles (whether each worked and its percent; never the DC). The DM
// clears it.
export const GET = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const campaignId = parseId((await params).id);
  const [entries, haggles] = await Promise.all([getShopLog(campaignId, user.id), getShopHaggleLog(campaignId, user.id)]);
  if (!entries || !haggles) throw new CodedHttpError(404, "notFound");
  const shop = shopRules(getRules());
  return NextResponse.json({ entries: entries.map((e) => ({ ...e, priceText: shop ? formatPrice(e.price, shop) : `${e.price} cp` })), haggles });
});

export const DELETE = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const campaignId = parseId((await params).id);
  const removed = await clearShopLog(campaignId, user.id);
  if (removed === null) throw new CodedHttpError(404, "notFound");
  return NextResponse.json({ removed });
});
