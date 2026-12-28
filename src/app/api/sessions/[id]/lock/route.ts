import { NextRequest, NextResponse } from "next/server";
import { apiAuth as auth } from "@/lib/auth/api-auth";
import { lockSession, unlockSession } from "@/lib/db/queries/sessions";
import { withApi, parseId, codedError } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

export const POST = withApi(async (
  _req: NextRequest,
  { params }: Params,
): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id } = await params;
  const locked = await lockSession(parseId(id), session.user.id);
  if (locked === "catalog") {
    return codedError(409, "campaignInCatalog");
  }
  if (!locked) {
    return codedError(404, "sessionNotFound");
  }

  return NextResponse.json({ success: true });
});

export const DELETE = withApi(async (
  _req: NextRequest,
  { params }: Params,
): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id } = await params;
  const unlocked = await unlockSession(parseId(id), session.user.id);
  if (!unlocked) {
    return codedError(404, "sessionNotFound");
  }

  return NextResponse.json({ success: true });
});
