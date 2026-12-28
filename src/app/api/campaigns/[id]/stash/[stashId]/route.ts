import { NextRequest, NextResponse } from "next/server";
import { assertFieldSizes } from "@/lib/api/limits";
import { CodedHttpError, parseBody, withApi } from "@/lib/api/route-helpers";
import { requireStashEntry } from "@/lib/api/stash-auth";
import { STASH_KIND_TABLE } from "@/lib/schemas/stash";
import { deleteStashEntry, updateStashEntry } from "@/lib/db/queries/stash";
import { z } from "zod";

type Params = { params: Promise<{ id: string; stashId: string }> };


const entryFrom = async (params: Params["params"]) => {
  const p = await params;
  return requireStashEntry(p.id, p.stashId);
};

// One entry with its time of change (the MCP copies an enemy template into an
// encounter with it, and the copies remember when).
export const GET = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const { entry } = await entryFrom(params);
  return NextResponse.json({ id: entry.id, kind: entry.kind, data: entry.data, updatedAt: entry.updatedAt.toISOString() });
});

// Editing the entry edits it everywhere: sessions and characters read their
// content from here.
export const PUT = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const { campaignId, stashId, entry } = await entryFrom(params);
  const schema = STASH_KIND_TABLE[entry.kind].inputSchema;
  const { data } = await parseBody(req, z.object({ data: schema }));
  await assertFieldSizes(data);
  const row = await updateStashEntry(campaignId, stashId, data);
  return NextResponse.json(row);
});

export const DELETE = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const { campaignId, stashId } = await entryFrom(params);
  const result = await deleteStashEntry(campaignId, stashId);
  if (result === "in_use") throw new CodedHttpError(409, "stashInUse");
  if (result === "not_found") throw new CodedHttpError(404, "stashEntryNotFound");
  return NextResponse.json({ success: true });
});

