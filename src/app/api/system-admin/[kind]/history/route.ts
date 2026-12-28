import { NextRequest, NextResponse } from "next/server";
import { HttpError, withApi } from "@/lib/api/route-helpers";
import { listKindHistory } from "@/lib/db/queries/system-data";
import { requireRulesAdmin, writableKind } from "../../kind-save";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ kind: string }> };

// The earlier versions of one kind of the rules data, newest first:
// when each was saved, by whom, and how large it is. Without the values,
// which the restore reads on the server. Only for the admin in the browser.
export const GET = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  await requireRulesAdmin();
  const { kind } = await params;
  if (!writableKind(kind)) throw new HttpError(404, "Unknown kind");
  return NextResponse.json(await listKindHistory(kind));
});
