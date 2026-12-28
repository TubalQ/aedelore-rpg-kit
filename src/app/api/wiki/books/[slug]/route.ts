import { NextRequest, NextResponse } from "next/server";
import {
  getBookBySlug,
  getChaptersByBook,
  getPagesByBook,
  getPagesByBookWithContent,
} from "@/lib/db/queries/wiki";
import { toPublicWiki, viewerCanSeeGmContent } from "@/lib/wiki/public-view";
import { withApi } from "@/lib/api/route-helpers";
import { withGameTables } from "@/lib/wiki/fill-game-tables";
import { loadActiveSystem, loadCreatures } from "@/systems/load";
import { wikiLangParam } from "@/lib/wiki/lang-param";
import { localizeBook, localizeChapter, localizePage } from "@/lib/wiki/localize";

type Params = { params: Promise<{ slug: string }> };

// Publik läsning: en bok som träd (metadata + kapitel + sidor). `?full=1` → sidorna
// inkluderar brödtext (för MCP:ns get_rules), with the game tables as HTML
// tables from the game data (fill-game-tables.ts). Publikt via proxy (/api/wiki).
// `?lang` gives each entry's version in that language where it has one; `lang` on
// each says which language it got. The game tables are in the language asked
// for, also on a page that came in English (fill-game-tables.ts).
export const GET = withApi(async (req: NextRequest, { params }: Params) => {
  const { slug } = await params;
  const lang = wikiLangParam(req);
  const book = await getBookBySlug(slug);
  if (!book) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const full = req.nextUrl.searchParams.get("full") === "1";
  const [chapters, pages] = await Promise.all([
    getChaptersByBook(book.id),
    full ? getPagesByBookWithContent(book.id, lang) : getPagesByBook(book.id),
  ]);
  const gm = await viewerCanSeeGmContent();
  return NextResponse.json({
    ...toPublicWiki(localizeBook(book, lang), gm),
    chapters: chapters.map((c) => toPublicWiki(localizeChapter(c, lang), gm)),
    pages: await withGameTables(pages.map((p) => toPublicWiki(localizePage(p, lang), gm)), loadActiveSystem, loadCreatures, lang),
  });
});
