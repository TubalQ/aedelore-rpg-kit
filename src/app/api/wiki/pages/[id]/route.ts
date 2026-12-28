import { NextRequest, NextResponse } from "next/server";
import { getPageById } from "@/lib/db/queries/wiki";
import { toPublicWiki, viewerCanSeeGmContent } from "@/lib/wiki/public-view";
import { withApi, parseId } from "@/lib/api/route-helpers";
import { withGameTables } from "@/lib/wiki/fill-game-tables";
import { loadActiveSystem, loadCreatures } from "@/systems/load";
import { wikiLangParam } from "@/lib/wiki/lang-param";
import { localizePage } from "@/lib/wiki/localize";

type Params = { params: Promise<{ id: string }> };

// Publik läsning: en wiki-sidas fulla innehåll via id (icke-deletad). Ligger under /api/wiki
// (publikt via proxy). Används av MCP:n för att hydrera sök-/listträffar med brödtext -
// sök-API:t returnerar bara metadata. A game table on the page comes as an
// HTML table from the game data (fill-game-tables.ts). `?lang` gives the
// version in that language where there is one; `lang` says which language came. The
// game tables are in the language asked for, also on a page that came in
// English (fill-game-tables.ts).
export const GET = withApi(async (req: NextRequest, { params }: Params) => {
  const { id } = await params;
  const lang = wikiLangParam(req);
  const pageId = parseId(id);
  if (!Number.isInteger(pageId)) {
    return NextResponse.json({ error: "Invalid ID" }, { status: 400 });
  }
  const page = await getPageById(pageId);
  if (!page) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const [shown] = await withGameTables([toPublicWiki(localizePage(page, lang), await viewerCanSeeGmContent())], loadActiveSystem, loadCreatures, lang);
  return NextResponse.json(shown);
});
