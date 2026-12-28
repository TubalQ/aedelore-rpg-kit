import { NextRequest, NextResponse } from "next/server";
import { getBooks } from "@/lib/db/queries/wiki";
import { withApi } from "@/lib/api/route-helpers";
import { wikiLangParam } from "@/lib/wiki/lang-param";
import { localizeBook } from "@/lib/wiki/localize";

// The books in the language asked for (`?lang`), English by default; each
// says in `lang` which it got. The order is the stored one (sortOrder, then
// the English title), whatever the language.
export const GET = withApi(async (req: NextRequest): Promise<NextResponse> => {
  const lang = wikiLangParam(req);
  const books = await getBooks();
  return NextResponse.json(books.map((b) => localizeBook(b, lang)));
});
