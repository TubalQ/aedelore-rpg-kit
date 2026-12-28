import { NextRequest, NextResponse } from "next/server";
import { readChatPage, readChatSummary, sendChatMessage } from "@/lib/db/queries/chat";
import { createRateLimiter } from "@/lib/api/rate-limit";
import { CodedHttpError, parseBody, parseId, requireSessionUser, validationError, withApi } from "@/lib/api/route-helpers";
import { CHAT_BURST, ChatPageQuerySchema, SendChatMessageSchema, type ChatPage, type ChatSent } from "@/lib/schemas/chat";

type Params = { params: Promise<{ id: string }> };

// Browser session only (see ../route.ts). The daily cap is counted in the
// database (sendChatMessage); this catches a burst, per account and process.
const tooFast = createRateLimiter(CHAT_BURST.limit, CHAT_BURST.windowMs);

/**
 * A page of one conversation: ?with=group|<user id>, and ?before=<message id>
 * for older messages. The newest page also carries the reader's summary, so
 * a new message costs an open chat one request.
 */
export const GET = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse<ChatPage>> => {
  const user = await requireSessionUser();
  const campaignId = parseId((await params).id);
  const query = ChatPageQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!query.success) throw validationError(query.error);
  const page = await readChatPage(campaignId, user.id, query.data.with, query.data.before);
  if (query.data.before !== undefined) return NextResponse.json(page);
  const summary = await readChatSummary(campaignId, user.id);
  return NextResponse.json(summary ? { ...page, summary } : page);
}, { gameData: false });

/** Sends a message to the group, to one person, or (the DM) to several players at once. */
export const POST = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse<ChatSent>> => {
  const user = await requireSessionUser();
  const campaignId = parseId((await params).id);
  const input = await parseBody(req, SendChatMessageSchema);
  if (tooFast(user.id)) throw new CodedHttpError(429, "chatTooFast");
  return NextResponse.json(await sendChatMessage(campaignId, user.id, input), { status: 201 });
}, { gameData: false });
