import type { MetadataRoute } from "next";
import { publicPath } from "@/lib/i18n/public-path";
import { LOCALES } from "@/lib/schemas/preferences";
import { siteOrigin } from "@/lib/seo/origin";

export const dynamic = "force-dynamic";

/**
 * Search engines read the public pages and the pictures. They keep out of
 * the API, of the wiki's search, whose many addresses (one per tag and query)
 * only list pages the sitemap has, and of the book's files: the book page is
 * what a search should find, and a crawler fetching the PDFs costs a large
 * download each time for nothing (the files also say noindex, see next.config.ts).
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  return {
    rules: { userAgent: "*", allow: ["/api/media/"], disallow: ["/api/", "/uploads/book/*.pdf", ...LOCALES.map((locale) => publicPath("/wiki/search", locale))] },
    sitemap: new URL("/sitemap.xml", await siteOrigin()).href,
  };
}
