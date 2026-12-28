import { NextRequest, NextResponse } from "next/server";
import { apiAuth as auth } from "@/lib/auth/api-auth";
import { getKindForEditor } from "@/lib/db/queries/system-data";
import { ExpectedUpdatedAtSchema, KIND_SCHEMAS } from "@/lib/schemas/system-data";
import { withApi, readJsonObject } from "@/lib/api/route-helpers";
import { saveKind, writableKind } from "../kind-save";

export const dynamic = "force-dynamic";

// Kinds an admin may READ (to populate the editor's cross-reference dropdowns),
// including `attributes`, which is edited in the AttributesEditor and whose
// attribute and skill names the editor also needs for the bonus pickers.
const READABLE_KINDS = new Set([...Object.keys(KIND_SCHEMAS), "attributes"]);

type AdminGate = { error: string; status: 401 | 403 } | { userId: string };

/** The signed-in admin's user id, or the error to answer with. */
async function requireAdmin(): Promise<AdminGate> {
  const session = await auth();
  if (!session?.user?.id) return { error: "Unauthorized", status: 401 };
  if (!session.user.isAdmin) return { error: "Forbidden", status: 403 };
  return { userId: session.user.id };
}

export const GET = withApi(async (
  _req: NextRequest,
  { params }: { params: Promise<{ kind: string }> },
) => {
  const gate = await requireAdmin();
  if ("error" in gate) return NextResponse.json({ error: gate.error }, { status: gate.status });
  const { kind } = await params;
  if (!READABLE_KINDS.has(kind)) {
    return NextResponse.json({ error: "Unknown kind" }, { status: 404 });
  }
  // updatedAt marks the version: the editor sends it back with its save.
  return NextResponse.json({ kind, ...(await getKindForEditor(kind)) });
});

export const PUT = withApi(async (
  req: NextRequest,
  { params }: { params: Promise<{ kind: string }> },
) => {
  const gate = await requireAdmin();
  if ("error" in gate) return NextResponse.json({ error: gate.error }, { status: gate.status });
  const { kind } = await params;
  if (!writableKind(kind)) return NextResponse.json({ error: "Unknown kind" }, { status: 404 });

  const body = await readJsonObject(req);
  // The version the editor loaded; a page from before the check sends none.
  const expected = ExpectedUpdatedAtSchema.safeParse(body.expectedUpdatedAt);
  if (!expected.success) {
    return NextResponse.json({ error: "Validation failed", details: ["expectedUpdatedAt: not a time"] }, { status: 400 });
  }
  return saveKind(kind, body.data, gate.userId, expected.data);
});
