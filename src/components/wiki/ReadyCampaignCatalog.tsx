import Link from "next/link";
import { T } from "@/components/ui/t";
import { CatalogLangBadge } from "@/components/ready-campaign/catalog-badges";
import { CatalogLangFilter } from "@/components/ready-campaign/catalog-lang-filter";
import { filterByCatalogLang } from "@/lib/campaign/catalog";
import type { Locale } from "@/lib/schemas/preferences";

/** A published ready campaign as the public wiki shows it: no content, only a short description. */
export type WikiCatalogEntry = { id: number; name: string; blurb: string; lang: Locale };

// The catalog of ready campaigns in the wiki book that lists it. The
// campaigns open in Färdiga kampanjer, which needs an account: a signed-out
// reader goes through the sign-in and comes back to the campaign. The
// language filter is plain links to ?lang=sv|en on the book's address.
export function ReadyCampaignCatalog({
  entries,
  basePath,
  lang,
}: {
  entries: readonly WikiCatalogEntry[];
  basePath: string;
  lang: Locale | null;
}) {
  const shown = filterByCatalogLang(entries, lang);
  return (
    <section className="mb-10 space-y-4">
      <p className="max-w-2xl text-sm text-text-muted"><T k="wiki.readyCampaignsIntro" /></p>
      {entries.length === 0 ? (
        <p className="py-8 text-center text-text-muted"><T k="wiki.readyCampaignsEmpty" /></p>
      ) : (
        <CatalogLangFilter basePath={basePath} active={lang} />
      )}
      {entries.length > 0 && shown.length === 0 && (
        <p className="py-8 text-center text-text-muted"><T k="readyCampaign.noneInLang" /></p>
      )}
      {shown.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((entry) => (
            <Link
              prefetch={false}
              key={entry.id}
              href={`/ready-campaigns/${entry.id}`}
              className="group flex flex-col gap-2 rounded-lg border border-border bg-bg-surface p-4 transition-colors hover:border-accent-gold/40"
            >
              <h2 lang={entry.lang} className="font-medium text-text-base transition-colors group-hover:text-accent-gold">{entry.name}</h2>
              {entry.blurb && <p lang={entry.lang} className="text-xs text-text-muted">{entry.blurb}</p>}
              <span className="mt-auto flex items-center justify-between gap-2 text-xs">
                <CatalogLangBadge lang={entry.lang} />
                <span className="text-accent-gold"><T k="wiki.readyCampaignsOpen" /> →</span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
