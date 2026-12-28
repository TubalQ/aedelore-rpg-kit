import { NextResponse, type NextRequest } from "next/server";
import { CodedHttpError, parseBody, requireSessionUser, withApi } from "@/lib/api/route-helpers";
import { resolvePalettes } from "@/lib/domain/themes";
import { getUserPreferences, updateUserPreferences } from "@/lib/db/queries/users";
import { UpdateUserPreferencesSchema } from "@/lib/schemas/preferences";
import { loadActiveSystem } from "@/systems/load";

// The palette (and the one per light/dark mode) and language of the
// signed-in account. Only the person in
// the browser reads and sets them: the MCP has no interface to colour or
// translate, so a bearer token gets 401 here.

export const GET = withApi(async (): Promise<NextResponse> => {
  const user = await requireSessionUser();
  const preferences = await getUserPreferences(user.id);
  if (!preferences) throw new CodedHttpError(404, "notFound");
  return NextResponse.json(preferences);
});

export const PATCH = withApi(async (req: NextRequest): Promise<NextResponse> => {
  const user = await requireSessionUser();
  const patch = await parseBody(req, UpdateUserPreferencesSchema);
  const ids = [patch.theme, patch.themeLight, patch.themeDark].filter((id) => id !== undefined);
  if (ids.length > 0) {
    const palettes = resolvePalettes((await loadActiveSystem()).palettes);
    if (ids.some((id) => !Object.hasOwn(palettes, id))) throw new CodedHttpError(400, "unknownPalette");
  }
  const preferences = await updateUserPreferences(user.id, patch);
  if (!preferences) throw new CodedHttpError(404, "notFound");
  return NextResponse.json(preferences);
});
