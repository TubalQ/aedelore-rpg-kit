import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { unblockChatUser } from "@/lib/db/queries/chat";
import { CodedHttpError, parseId, requireSessionUser, withApi } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string; userId: string }> };

/** Lifts the caller's block of someone (browser session only). */
export const DELETE = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse<{ ok: true }>> => {
  const user = await requireSessionUser();
  const { id, userId } = await params;
  const campaignId = parseId(id);
  const other = z.uuid().safeParse(userId);
  if (!other.success) throw new CodedHttpError(400, "invalidId", { label: "userId" });
  await unblockChatUser(campaignId, user.id, other.data.toLowerCase());
  return NextResponse.json({ ok: true });
}, { gameData: false });
