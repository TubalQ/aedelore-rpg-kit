import type { MetadataRoute } from "next";
import { getBooks, getSitemapPages } from "@/lib/db/queries/wiki";
import { BASE_LOCALE } from "@/lib/i18n/locales";
import { pageEdition } from "@/lib/landing/landing";
import { siteOrigin } from "@/lib/seo/origin";
import { buildSitemap } from "@/lib/seo/sitemap";
import { loadActiveSystem } from "@/systems/load";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [origin, books, pages, { landing }] = await Promise.all([siteOrigin(), getBooks(), getSitemapPages(), loadActiveSystem()]);
  // The book page is there when the book has an edition to show (app/book/page.tsx).
  const bookPage = landing.book !== undefined && pageEdition(landing.book, BASE_LOCALE) !== null;
  return buildSitemap(origin, books, pages, { bookPage });
}
