import { randomInt } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { ShopActionSchema } from "@/lib/schemas/shop";
import { shopAction, shopHaggle } from "@/lib/db/queries/shop";
import { getShopQuote } from "@/lib/db/queries/shop-quote";
import { parseBody, parseId, requireApiUser, withApi } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

// The quote: what the campaign's open shop sells this character, repairs and
// buys from it, at its prices (lib/character/shop-quote.ts), by the
// character's owner only; { size: null } while the shop is closed. Each
// offer and sellable row carries the request a purchase or a sale sends back
// with the price it read.
export const GET = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const id = parseId((await params).id);
  return NextResponse.json(await getShopQuote(id, user.id));
});

// A purchase or a repair in the campaign's open shop, by the
// character's owner only, paid from its purse. The body carries the price the
// page showed; another price is refused (shopPriceChanged). A haggle: the
// server rolls, and the answer never holds the DC.
export const POST = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const id = parseId((await params).id);
  const action = await parseBody(req, ShopActionSchema);
  if (action.action === "haggle") return NextResponse.json(await shopHaggle(id, user.id, (sides) => randomInt(1, sides + 1)));
  return NextResponse.json(await shopAction(id, user.id, action));
});
