import { NextRequest, NextResponse } from "next/server";
import { CodedHttpError, withApi } from "@/lib/api/route-helpers";
import { clientDictionary } from "@/lib/i18n/client-dictionary";
import { parseLocale } from "@/lib/i18n/locale-cookie";

type Params = { params: Promise<{ locale: string }> };

/**
 * A language's dictionary for the browser (dictionary-holder.ts), which
 * bundles none: asked for when the reader changes to a language the page was
 * not sent in. Public, as the pages that change language are. The same for
 * every reader (the admin's overrides come with the page), so it may be cached;
 * the browser asks with the version of the dictionaries it has (?v=), so a
 * release is not answered from an older cache.
 */
export const GET = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const code = (await params).locale;
  const locale = parseLocale(code);
  if (!locale) throw new CodedHttpError(404, "unknownLocale", { locale: code.slice(0, 20) });
  return NextResponse.json(clientDictionary(locale), { headers: { "Cache-Control": "public, max-age=3600" } });
}, { gameData: false });
