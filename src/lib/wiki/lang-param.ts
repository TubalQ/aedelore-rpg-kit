import type { NextRequest } from "next/server";
import { validationError } from "@/lib/api/route-helpers";
import type { Locale } from "@/lib/schemas/preferences";
import { WikiLangParamSchema } from "@/lib/schemas/wiki";

/**
 * The language a caller of the public wiki API asks for (`?lang`), English
 * without one; an unknown one is a 400. Only the URL decides: never the cookie
 * or the account, so the MCP stays English and the answer can be cached by URL.
 */
export function wikiLangParam(req: NextRequest): Locale {
  const parsed = WikiLangParamSchema.safeParse({ lang: req.nextUrl.searchParams.get("lang") ?? undefined });
  if (!parsed.success) throw validationError(parsed.error);
  return parsed.data.lang;
}
