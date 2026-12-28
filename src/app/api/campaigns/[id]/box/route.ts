import { NextRequest, NextResponse } from "next/server";
import { assertFieldSizes, assertStashUnderCount } from "@/lib/api/limits";
import { CampaignBoxActionSchema } from "@/lib/schemas/campaign";
import { StashQuestSchema } from "@/lib/schemas/stash";
import { createStashEntry, deleteStashEntry, getStashEntry, listStash } from "@/lib/db/queries/stash";
import { CodedHttpError, parseBody, withApi } from "@/lib/api/route-helpers";
import { giveStashEntry, requireStashDm } from "@/lib/api/stash-auth";

// The original item-box API, kept for existing clients (the MCP box tools).
// The box IS the campaign stash now; see /api/campaigns/:id/stash.

type Params = { params: Promise<{ id: string }> };

export const GET = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const { campaignId } = await requireStashDm((await params).id);
  const entries = await listStash(campaignId);
  // Equipment carries its place in the custom shop (price, stock, tick).
  return NextResponse.json(entries.map(({ id, kind, data, sortOrder, shop }) => ({ id, kind, data, sortOrder, ...(shop ? { shop } : {}) })));
});

export const POST = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const { campaignId, userId } = await requireStashDm((await params).id);
  const action = await parseBody(req, CampaignBoxActionSchema);

  switch (action.action) {
    case "add": {
      const item = action.item;
      await assertFieldSizes(item.kind === "quest" ? item.quest : item.equipment);
      await assertStashUnderCount(campaignId, item.kind);
      const row =
        item.kind === "quest"
          ? await createStashEntry(campaignId, "quest", StashQuestSchema.parse(item.quest))
          : await createStashEntry(campaignId, "equipment", item.equipment);
      return NextResponse.json(row);
    }
    case "remove": {
      const result = await deleteStashEntry(campaignId, action.id);
      if (result === "in_use") throw new CodedHttpError(409, "stashInUse");
      if (result === "not_found") throw new CodedHttpError(404, "notFound");
      return NextResponse.json({ success: true });
    }
    case "handout": {
      // The entry stays in the stash; the character gets a linked copy.
      const entry = await getStashEntry(campaignId, action.id);
      if (!entry) throw new CodedHttpError(404, "notFound");
      const result = await giveStashEntry(entry, action.characterId, userId, campaignId);
      if (!result) throw new CodedHttpError(404, "characterNotInCampaign");
      return NextResponse.json(result);
    }
  }
});
