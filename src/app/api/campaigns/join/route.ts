import { NextRequest, NextResponse } from "next/server";
import { apiAuth as auth } from "@/lib/auth/api-auth";
import { JoinCampaignSchema } from "@/lib/schemas/campaign";
import { joinCampaign } from "@/lib/db/queries/campaigns";
import { withApi, readJson, codedError, validationError } from "@/lib/api/route-helpers";
import { checkLimit, recordFailure } from "@/lib/auth/rate-limit";

// A player may get the code wrong 5 times in 15 minutes, then waits (the same
// limiter as sign-in, its own key): guessing a campaign's code is out of
// reach, a typo is not.
const wrongCodeKey = (userId: string): string => `invite:${userId}`;

export const POST = withApi(async (req: NextRequest): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const body = await readJson(req);
  const parsed = JoinCampaignSchema.safeParse(body);
  if (!parsed.success) {
    throw validationError(parsed.error);
  }

  if (checkLimit(wrongCodeKey(session.user.id)).blocked) return codedError(429, "tooManyAttempts");
  const result = await joinCampaign(parsed.data.shareCode, session.user.id, parsed.data.characterId);
  if ("code" in result) {
    if (result.code === "inviteCodeInvalid") recordFailure(wrongCodeKey(session.user.id));
    // A full campaign is a limit, 409 like the other limits on stored data.
    return codedError(result.code === "campaignFull" ? 409 : 400, result.code, result.params);
  }

  return NextResponse.json(result);
});
