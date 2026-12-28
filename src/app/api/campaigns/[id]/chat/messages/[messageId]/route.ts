import { NextRequest, NextResponse } from "next/server";
import { removeChatMessage } from "@/lib/db/queries/chat";
import { CodedHttpError, parseId, requireSessionUser, withApi } from "@/lib/api/route-helpers";
import { ChatMessageIdSchema } from "@/lib/schemas/chat";

type Params = { params: Promise<{ id: string; messageId: string }> };

/** Removes a message: the sender's own, or any message in the group for the DM (browser session only). */
export const DELETE = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse<{ ok: true }>> => {
  const user = await requireSessionUser();
  const { id, messageId } = await params;
  const campaignId = parseId(id);
  const parsed = /^\d+$/.test(messageId) ? ChatMessageIdSchema.safeParse(messageId) : null;
  if (!parsed?.success) throw new CodedHttpError(400, "invalidId", { label: "messageId" });
  if (!(await removeChatMessage(campaignId, user.id, parsed.data))) throw new CodedHttpError(404, "chatMessageNotFound");
  return NextResponse.json({ ok: true });
}, { gameData: false });
