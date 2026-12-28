import { NextRequest, NextResponse } from "next/server";
import { apiAuth as auth, sessionAuth } from "@/lib/auth/api-auth";
import { restoreCharacter, permanentDeleteCharacter } from "@/lib/db/queries/characters";
import { assertRestoreUnderCount } from "@/lib/api/limits";
import { withApi, parseId, codedError } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

export const POST = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id } = await params;
  const characterId = parseId(id);
  // The restored character must fit under the limit, or trash, create
  // and restore would pass it.
  await assertRestoreUnderCount("characters", session.user.id);
  const result = await restoreCharacter(characterId, session.user.id);
  if (!result) {
    return codedError(404, "notFound");
  }
  return NextResponse.json(result);
});

export const DELETE = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  // Emptying the trash for good is the browser session's alone, never an MCP token's.
  const session = await sessionAuth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id } = await params;
  const result = await permanentDeleteCharacter(parseId(id), session.user.id);
  if (!result) {
    return codedError(404, "notFound");
  }
  return new NextResponse(null, { status: 204 });
});
