import { NextRequest, NextResponse } from "next/server";
import { markChatRead, readChatSummary } from "@/lib/db/queries/chat";
import { CodedHttpError, parseBody, parseId, requireSessionUser, withApi } from "@/lib/api/route-helpers";
import { MarkChatReadSchema, type ChatRead } from "@/lib/schemas/chat";

type Params = { params: Promise<{ id: string }> };

/**
 * Marks a conversation read up to a message (browser session only), and
 * answers with the summary as it is now, so the page needs no second request
 * for the unread counts.
 */
export const POST = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse<ChatRead>> => {
  const user = await requireSessionUser();
  const campaignId = parseId((await params).id);
  const input = await parseBody(req, MarkChatReadSchema);
  await markChatRead(campaignId, user.id, input.with, input.lastId);
  const summary = await readChatSummary(campaignId, user.id);
  if (!summary) throw new CodedHttpError(404, "campaignNotFound");
  return NextResponse.json({ ok: true, summary });
}, { gameData: false });
