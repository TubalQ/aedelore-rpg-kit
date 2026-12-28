import { getKind } from "@/lib/db/queries/system-data";
import { withApi } from "@/lib/api/route-helpers";
import { MEDIA_HEADERS } from "@/lib/csp/policy";
import { renderAvatar } from "@/lib/avatar/render";
import {
  AVATAR_RENDER_VERSION,
  DEFAULT_AVATAR_STYLE,
  isAvatarStyle,
  type AvatarStyle,
} from "@/lib/avatar/styles";

export const dynamic = "force-dynamic";

// The style in the URL, or else the active game system's theme (live, from
// the DB), or else the default.
async function pickStyle(requested: string | null): Promise<AvatarStyle> {
  if (isAvatarStyle(requested)) return requested;
  const theme = (await getKind("theme")) as { avatarStyle?: string } | null;
  const configured = theme?.avatarStyle;
  return isAvatarStyle(configured) ? configured : DEFAULT_AVATAR_STYLE;
}

// Generates avatar SVGs locally from a seed (no external calls). A URL from
// avatarUrl() names seed, style and render version, so its answer never
// changes and is cached for a year. Any other URL (an old page without
// style or version) is answered with no-cache, so a figure drawn by this
// version is never stored under a URL that meant another one.
export const GET = withApi(async (req: Request): Promise<Response> => {
  const params = new URL(req.url).searchParams;
  const seed = params.get("seed") || "default";
  const requested = params.get("style");
  const style = await pickStyle(requested);
  const pinned = isAvatarStyle(requested) && params.get("v") === AVATAR_RENDER_VERSION;
  return new Response(renderAvatar(style, seed), {
    headers: {
      ...MEDIA_HEADERS,
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": pinned ? "public, max-age=31536000, immutable" : "no-cache",
    },
  });
}, { gameData: false });
