import { NextRequest, NextResponse } from "next/server";
import { assertFieldSizes } from "@/lib/api/limits";
import { SessionDataSchema, UpdateSessionSchema } from "@/lib/schemas/session";
import { readDataPatch } from "@/lib/schemas/tolerant";
import { validDataPatch } from "@/lib/api/data-patch";
import {
  getSessionById,
  updateSession,
  softDeleteSession,
} from "@/lib/db/queries/sessions";
import { CodedHttpError, parseBody, parseId, requireApiUser, withApi } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

export const GET = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const id = parseId((await params).id);
  const gameSession = await getSessionById(id, user.id);
  if (!gameSession) throw new CodedHttpError(404, "sessionNotFound");
  return NextResponse.json(gameSession);
});

export const PUT = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const id = parseId((await params).id);
  const { data, base, tried, ...meta } = await parseBody(req, UpdateSessionSchema);

  // The data patch is merged into stored JSONB, so it is checked with the
  // strict form of the schema every read uses: unknown keys and values the
  // read would turn into defaults are refused, and every value is stored in
  // the shape a later read returns.
  let dataPatch: Record<string, unknown> | undefined;
  if (data) {
    dataPatch = validDataPatch(SessionDataSchema, data, "session");
    await assertFieldSizes(dataPatch);
  }

  // The base (and what a failed save tried) is compared with stored data, so it
  // is read like stored data. Keys the schema does not know are dropped.
  const known = (values: Record<string, unknown> | undefined): Record<string, unknown> | undefined =>
    values ? readDataPatch(SessionDataSchema, values) : undefined;

  const updated = await updateSession(id, user.id, { ...meta, data: dataPatch, base: known(base), tried: known(tried) });
  if (!updated) throw new CodedHttpError(404, "sessionNotFoundOrLocked");
  // Keys merged with someone else's change, or not written at all: only when there are any.
  return NextResponse.json({
    ...updated.session,
    ...(updated.conflicts.length > 0 ? { conflicts: updated.conflicts } : {}),
    ...(updated.merged.length > 0 ? { merged: updated.merged } : {}),
  });
});

export const DELETE = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const id = parseId((await params).id);
  const deleted = await softDeleteSession(id, user.id);
  if (deleted === "locked") throw new CodedHttpError(409, "sessionLockedNoDelete");
  if (!deleted) throw new CodedHttpError(404, "sessionNotFound");
  return NextResponse.json({ success: true });
});
