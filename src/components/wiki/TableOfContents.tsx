import { T } from "@/components/ui/t";
import { TOC_ID_ATTR, TOC_MIN_ITEMS, type TocItem } from "@/lib/wiki/headings";
import { TocLinks } from "@/components/wiki/TocLinks";

interface TableOfContentsProps {
  /** The page's sections, anchored on the server (lib/wiki/headings.ts). */
  items: readonly TocItem[];
  /** "sidebar" (default) = sticky högerspalt ≥lg; "inline" = hopfällbar
      dropdown <lg - mobil/platta saknade tidigare TOC helt. */
  variant?: "sidebar" | "inline";
}

const TITLE_ID = "wiki-toc-title";

/** A link's attributes: its section's anchor, and the anchor for TocLinks to find it by. */
const linkTo = (id: string) => ({ href: `#${id}`, [TOC_ID_ATTR]: id });

// The links are plain hash links in the server's HTML, so they work without
// JavaScript and land below the sticky header (scroll-margin, globals.css).
// TocLinks adds the smooth scroll and, in the sidebar, the highlight of the
// section being read. The sidebar is hidden while a book's spoiler notice is
// closed (.wiki-toc-sidebar, globals.css); the inline list is inside it.
export function TableOfContents({ items, variant = "sidebar" }: TableOfContentsProps) {
  if (items.length < TOC_MIN_ITEMS) return null;
  const ids = items.map((i) => i.id);

  if (variant === "inline") {
    return (
      <details className="lg:hidden mb-6 rounded border border-border bg-bg-surface/50">
        <summary className="cursor-pointer select-none px-3 py-2.5 text-sm text-text-muted marker:text-accent-gold">
          <T k="wiki.tableOfContents" />
        </summary>
        <TocLinks ids={ids}>
          <ul className="px-3 pb-3 space-y-1">
            {items.map((item) => (
              <li key={item.id} className={item.level === 3 ? "ml-3" : ""}>
                <a {...linkTo(item.id)} className="block py-1.5 text-sm text-text-muted hover:text-accent-gold">
                  {item.text}
                </a>
              </li>
            ))}
          </ul>
        </TocLinks>
      </details>
    );
  }

  return (
    <nav aria-labelledby={TITLE_ID} className="wiki-toc-sidebar hidden lg:block w-56 shrink-0 sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto">
      <TocLinks ids={ids} highlight>
        <p id={TITLE_ID} className="text-[10px] uppercase tracking-wider text-text-faint mb-2"><T k="wiki.tableOfContents" /></p>
        <ul className="space-y-1 border-l border-border">
          {items.map((item) => (
            <li key={item.id} className={item.level === 3 ? "ml-3" : ""}>
              <a
                {...linkTo(item.id)}
                className="block rounded-r text-xs py-1 pl-3 -ml-px border-l-2 transition-colors border-transparent text-text-muted hover:text-text-base hover:border-text-faint aria-[current=location]:border-accent-gold aria-[current=location]:bg-accent-gold/[0.07] aria-[current=location]:text-accent-gold aria-[current=location]:hover:border-accent-gold aria-[current=location]:hover:text-accent-gold"
              >
                {item.text}
              </a>
            </li>
          ))}
        </ul>
      </TocLinks>
    </nav>
  );
}
