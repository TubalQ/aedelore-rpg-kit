import { NextRequest, NextResponse } from "next/server";
import { apiAuth as auth } from "@/lib/auth/api-auth";
import { ShareCodeActionSchema } from "@/lib/schemas/campaign";
import { closeShareCode, generateShareCode, revokeShareCode, rotateShareCode } from "@/lib/db/queries/campaigns";
import { CodedHttpError, codedError, parseBody, parseId, requireApiUser, withApi } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

/** The campaign's code, made now if it has none. */
export const POST = withApi(async (
  _req: NextRequest,
  { params }: Params,
): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id } = await params;
  const code = await generateShareCode(parseId(id), session.user.id);
  if (!code) {
    return codedError(404, "campaignNotFound");
  }

  return NextResponse.json({ shareCode: code });
});

/** "New code" (rotate) or "Close invitations" (close); everyone in the campaign stays. */
export const PATCH = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const id = parseId((await params).id);
  const { action } = await parseBody(req, ShareCodeActionSchema);

  if (action === "rotate") {
    const code = await rotateShareCode(id, user.id);
    if (!code) throw new CodedHttpError(404, "campaignNotFound");
    return NextResponse.json({ shareCode: code });
  }
  if (!(await closeShareCode(id, user.id))) throw new CodedHttpError(404, "campaignNotFound");
  return NextResponse.json({ shareCode: null });
});

/** Clears the code and removes every player (the MCP's revoke_share_code). */
export const DELETE = withApi(async (
  _req: NextRequest,
  { params }: Params,
): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id } = await params;
  const revoked = await revokeShareCode(parseId(id), session.user.id);
  if (!revoked) {
    return codedError(404, "campaignNotFound");
  }

  return NextResponse.json({ success: true });
});
