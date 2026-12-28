import { NextRequest, NextResponse } from "next/server";
import { HttpError, parseBody, withApi } from "@/lib/api/route-helpers";
import { getKindVersion } from "@/lib/db/queries/system-data";
import { KindRestoreSchema } from "@/lib/schemas/system-data";
import { requireRulesAdmin, saveKind, writableKind } from "../../kind-save";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ kind: string }> };

// Puts an earlier version of one kind of the rules data back. It is
// saved like an edit from the editor (saveKind): the kind's write schema, the
// cross-references, the guard on names still in use, the check that no one
// saved since the editor loaded (expectedUpdatedAt), and the history keeps
// the value it replaces. Only for the admin in the browser.
export const POST = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const userId = await requireRulesAdmin();
  const { kind } = await params;
  if (!writableKind(kind)) throw new HttpError(404, "Unknown kind");
  const { versionId, expectedUpdatedAt } = await parseBody(req, KindRestoreSchema);

  const version = await getKindVersion(kind, versionId);
  if (!version) throw new HttpError(404, "No such version of this kind");
  return saveKind(kind, version.data, userId, expectedUpdatedAt);
});
