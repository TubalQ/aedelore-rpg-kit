import { NextResponse } from "next/server";
import { requireAdmin, withApi } from "@/lib/api/route-helpers";
import { getBookDownloadStats } from "@/lib/db/queries/book-downloads";

export const dynamic = "force-dynamic";

/** How many times the book has been downloaded, for /settings-admin. */
export const GET = withApi(async (): Promise<NextResponse> => {
  await requireAdmin();
  return NextResponse.json(await getBookDownloadStats());
}, { gameData: false });
