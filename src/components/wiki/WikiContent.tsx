import type { PreparedWikiHtml } from "@/lib/wiki/prepare";

interface WikiContentProps {
  /** The HTML as lib/wiki/prepare.ts made it on the server: sanitized, anchored, links localized. */
  html: PreparedWikiHtml;
  /** The rest of a page split in two: its first paragraph is no lead-in. */
  continued?: boolean;
}

// A part of a wiki page's text. A Server Component: the HTML is prepared on
// the server, and the browser loads no DOMPurify for it. On a full page
// load the HTML still comes twice, as HTML and in the React payload, as it
// did before.
// The table of contents, the lightbox and the fantasy scripts find the text
// by the class wiki-content.
export function WikiContent({ html, continued = false }: WikiContentProps) {
  return (
    <div
      className={`wiki-content prose prose-invert prose-sm max-w-none${continued ? " wiki-content--cont" : ""}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
