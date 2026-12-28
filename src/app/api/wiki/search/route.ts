import { NextRequest, NextResponse } from "next/server";
import { WikiSearchParamsSchema } from "@/lib/schemas/wiki";
import { searchPages } from "@/lib/db/queries/wiki";
import { withApi } from "@/lib/api/route-helpers";
import { gameTableSearchTexts } from "@/lib/wiki/fill-game-tables";
import { loadActiveSystem } from "@/systems/load";
import { localizePage } from "@/lib/wiki/localize";

export const GET = withApi(async (req: NextRequest): Promise<NextResponse> => {
  const obj = Object.fromEntries(req.nextUrl.searchParams);
  const parsed = WikiSearchParamsSchema.safeParse(obj);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid search params", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  // A page is also found by a name in a table it shows from the game data.
  // The search covers English, Swedish and `lang`, which is also the language of the hits.
  const opts = parsed.data;
  const tables = opts.q.trim() ? gameTableSearchTexts(await loadActiveSystem(), opts.lang) : [];
  const results = await searchPages(opts, tables);
  return NextResponse.json(results.map((r) => localizePage(r, opts.lang)));
});
