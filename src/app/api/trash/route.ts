import { NextResponse } from "next/server";
import { apiAuth as auth } from "@/lib/auth/api-auth";
import { getDeletedCharacters } from "@/lib/db/queries/characters";
import { getDeletedCampaigns } from "@/lib/db/queries/campaigns";
import { getDeletedSessions } from "@/lib/db/queries/sessions";
import { getDeletedBooks, getDeletedChapters, getDeletedPages } from "@/lib/db/queries/wiki";
import { getSettings } from "@/lib/db/queries/app-settings";
import { purgeTrashHourly } from "@/lib/db/queries/trash-purge";
import { withApi, codedError } from "@/lib/api/route-helpers";

export const GET = withApi(async (): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  // What has been in the trash longer than trashDays goes first, so the list
  // does not show it (at most once an hour, see trash-purge.ts).
  await purgeTrashHourly();
  const [characters, campaigns, sessions, { limits }] = await Promise.all([
    getDeletedCharacters(session.user.id),
    getDeletedCampaigns(session.user.id),
    getDeletedSessions(session.user.id),
    getSettings(),
  ]);
  // The days before characters, campaigns and sessions here are deleted for good.
  const trashDays = limits.trashDays;

  if (session.user.isAdmin) {
    const [wikiBooks, wikiChapters, wikiPages] = await Promise.all([
      getDeletedBooks(),
      getDeletedChapters(),
      getDeletedPages(),
    ]);
    return NextResponse.json({ characters, campaigns, sessions, wikiBooks, wikiChapters, wikiPages, trashDays });
  }

  return NextResponse.json({ characters, campaigns, sessions, wikiBooks: [], wikiChapters: [], wikiPages: [], trashDays });
});
