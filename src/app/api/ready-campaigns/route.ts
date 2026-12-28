import { NextRequest, NextResponse } from "next/server";
import { listPublishedCatalog } from "@/lib/db/queries/ready-campaigns";
import { requireApiUser, withApi } from "@/lib/api/route-helpers";

// Färdiga kampanjer: the published ready campaigns, for every signed-in user.
export const GET = withApi(async (_req: NextRequest): Promise<NextResponse> => {
  await requireApiUser();
  return NextResponse.json(await listPublishedCatalog());
}, { gameData: false });
