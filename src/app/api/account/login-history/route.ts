import { NextResponse } from "next/server";
import { getLoginHistory } from "@/lib/db/queries/users";
import { requireSessionUser, withApi } from "@/lib/api/route-helpers";

// The account's own sign-in history (IP addresses, devices): the person at the
// keyboard's alone, never an MCP token's.
export const GET = withApi(async (): Promise<NextResponse> => {
  const user = await requireSessionUser();
  return NextResponse.json(await getLoginHistory(user.id));
});
