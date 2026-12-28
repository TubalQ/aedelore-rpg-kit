import { NextResponse, type NextRequest } from "next/server";
import { CodedHttpError, readJson, requireApiUser, withApi } from "@/lib/api/route-helpers";
import { getDisplayName, setDisplayName } from "@/lib/db/queries/users";
import { DISPLAY_NAME_MAX, DISPLAY_NAME_MIN, UpdateDisplayNameSchema, type DisplayNameState } from "@/lib/schemas/display-name";

// The account's own display name: the name the other members of
// a campaign see. Settings sets it, and the web asks for it before the first
// campaign is created or joined. Create and join take no name, so a client
// that never sets one (the MCP today) still works; others then see the
// character's name, else "Player".

export const GET = withApi(async (): Promise<NextResponse> => {
  const user = await requireApiUser();
  const state: DisplayNameState = { displayName: await getDisplayName(user.id) };
  return NextResponse.json(state);
});

export const PUT = withApi(async (req: NextRequest): Promise<NextResponse> => {
  const user = await requireApiUser();
  const parsed = UpdateDisplayNameSchema.safeParse(await readJson(req));
  if (!parsed.success) throw new CodedHttpError(400, "displayNameInvalid", { min: DISPLAY_NAME_MIN, max: DISPLAY_NAME_MAX });
  const saved = await setDisplayName(user.id, parsed.data.displayName);
  if (!saved) throw new CodedHttpError(404, "notFound");
  if ("code" in saved) throw new CodedHttpError(409, saved.code, { name: parsed.data.displayName });
  const state: DisplayNameState = { displayName: saved.displayName };
  return NextResponse.json(state);
});
