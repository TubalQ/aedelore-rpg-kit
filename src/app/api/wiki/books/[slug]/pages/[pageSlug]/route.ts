import { NextRequest, NextResponse } from "next/server";
import { getPageBySlug, resolvePageAlias } from "@/lib/db/queries/wiki";
import { toPublicWiki, viewerCanSeeGmContent } from "@/lib/wiki/public-view";
import { withApi } from "@/lib/api/route-helpers";
import { withGameTables } from "@/lib/wiki/fill-game-tables";
import { loadActiveSystem, loadCreatures } from "@/systems/load";
import { wikiLangParam } from "@/lib/wiki/lang-param";
import { localizePage } from "@/lib/wiki/localize";
import { BASE_LOCALE } from "@/lib/i18n/locales";

type Params = { params: Promise<{ slug: string; pageSlug: string }> };

// Publik läsning: en specifik sidas fulla innehåll via bok-slug + sid-slug (icke-deletad).
// Backar MCP:ns read_wiki_page. Publikt via proxy (/api/wiki). A game table on
// the page comes as an HTML table from the game data (fill-game-tables.ts).
// Another address (wiki_page_aliases: an old slug or the Swedish name) is a
// 308 to the page's own address, with `?lang` kept. The Location is
// relative: an absolute one built from the request could carry the wrong host
// behind the proxy. fetch follows it, and the page's `slug` in the answer
// tells the caller that the address was another one. `?lang` gives the
// version in that language where there is one; `lang` says which language came. The
// game tables are in the language asked for, also on a page that came in
// English (fill-game-tables.ts).
export const GET = withApi(async (req: NextRequest, { params }: Params) => {
  const { slug, pageSlug } = await params;
  const lang = wikiLangParam(req);
  const page = await getPageBySlug(slug, pageSlug);
  if (!page) {
    const movedTo = await resolvePageAlias(slug, pageSlug);
    if (movedTo) {
      const query = lang === BASE_LOCALE ? "" : `?lang=${lang}`;
      const location = `/api/wiki/books/${encodeURIComponent(slug)}/pages/${encodeURIComponent(movedTo)}${query}`;
      return NextResponse.json({ error: "Moved", slug: movedTo }, { status: 308, headers: { Location: location } });
    }
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const [shown] = await withGameTables([toPublicWiki(localizePage(page, lang), await viewerCanSeeGmContent())], loadActiveSystem, loadCreatures, lang);
  return NextResponse.json(shown);
});
