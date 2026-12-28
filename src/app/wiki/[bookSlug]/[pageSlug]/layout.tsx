import { notFound, permanentRedirect } from "next/navigation";
import { resolveWikiAddress, wikiPagePath } from "@/lib/wiki/address";
import { publicPath } from "@/lib/i18n/public-path";
import { getRequestLocale } from "@/lib/i18n/request-locale";

type Props = { children: React.ReactNode; params: Promise<{ bookSlug: string; pageSlug: string }> };

// The page's address, checked before anything is sent (the wiki has no
// loading views): an old address (wiki_page_aliases) is a real 308 to
// where the page is now, and an address with no page a real 404.
export default async function WikiPageLayout({ children, params }: Props) {
  const { bookSlug, pageSlug } = await params;
  const address = await resolveWikiAddress(bookSlug, pageSlug);
  if (!address) notFound();
  if ("movedTo" in address) permanentRedirect(publicPath(wikiPagePath(bookSlug, address.movedTo), await getRequestLocale()));
  return children;
}
