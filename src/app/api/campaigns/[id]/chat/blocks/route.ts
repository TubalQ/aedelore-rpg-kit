import { NextRequest, NextResponse } from "next/server";
import { blockChatUser } from "@/lib/db/queries/chat";
import { parseBody, parseId, requireSessionUser, withApi } from "@/lib/api/route-helpers";
import { BlockChatUserSchema } from "@/lib/schemas/chat";

type Params = { params: Promise<{ id: string }> };

/** Blocks someone in the campaign; the block holds in every campaign (browser session only). */
export const POST = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse<{ ok: true }>> => {
  const user = await requireSessionUser();
  const campaignId = parseId((await params).id);
  const input = await parseBody(req, BlockChatUserSchema);
  await blockChatUser(campaignId, user.id, input.userId.toLowerCase());
  return NextResponse.json({ ok: true });
}, { gameData: false });
