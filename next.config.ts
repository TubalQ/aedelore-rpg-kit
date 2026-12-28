import type { NextConfig } from "next";

/**
 * The static files under /uploads that get the sandbox of /api/media:
 * every path there except the rulebook PDF, which a browser shows in its PDF
 * viewer and a sandbox would block. Next matches a header's source against the
 * request path as sent and serves public files by the decoded path as well, so
 * /uploads/%69mages/x.svg is the file under images/ too; matching all of
 * /uploads covers those spellings. The proxy (src/proxy.ts) does not run for
 * /uploads, so these are the only headers the app adds there.
 */
export const UPLOADS_SOURCE = "/uploads/:path((?!rulebook\\.pdf$).*)";

/**
 * The same headers as MEDIA_HEADERS in src/lib/csp/policy.ts, written out:
 * `next start` reads this file in the image, which holds no src/, so it cannot
 * import them. src/lib/csp/upload-headers.test.ts keeps the two equal.
 */
export const UPLOADS_HEADERS = [
  { key: "content-security-policy", value: "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox" },
  { key: "x-content-type-options", value: "nosniff" },
  { key: "cross-origin-resource-policy", value: "same-site" },
];

/**
 * The landing page's book (GET /api/book) is always saved, never opened in the
 * sandbox above, and stays out of search engines: the PDFs directly under
 * /uploads/book/ (BookFileSchema), not the sample pages in pages/, which the
 * book page shows and search engines may find (src/app/robots.ts).
 */
export const BOOK_SOURCE = "/uploads/book/:file([^/]+\\.pdf)";
export const BOOK_HEADERS = [
  { key: "content-disposition", value: "attachment" },
  { key: "x-robots-tag", value: "noindex" },
];

/** The module every language's dictionary is listed in, as it is imported. */
export const I18N_DICTIONARIES = "@/lib/i18n/dictionaries";

const nextConfig: NextConfig = {
  // Dev server behind a proxy with another hostname: ALLOWED_DEV_ORIGINS=dev.example.com
  allowedDevOrigins: (process.env.ALLOWED_DEV_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
  // No next/image in the app. Turning the optimizer off closes the unused
  // /_next/image endpoint and keeps untrusted images away from sharp.
  images: { unoptimized: true },
  // The browser bundles no dictionary (src/lib/i18n/dictionaries.ts): it gets
  // the reader's with the page and any other from /api/i18n/<locale>. The
  // server, its render and the tests keep every language.
  // src/systems/client-bundle.test.ts reads this alias.
  turbopack: {
    resolveAlias: {
      [I18N_DICTIONARIES]: { browser: "./src/lib/i18n/dictionaries.browser.ts" },
    },
  },
  // Portraits and wiki images are files from players, served from the app's
  // origin: opened on their own they are sandboxed and never sniffed, and
  // another site cannot embed them.
  async headers() {
    return [{ source: UPLOADS_SOURCE, headers: UPLOADS_HEADERS }, { source: BOOK_SOURCE, headers: BOOK_HEADERS }];
  },
};

export default nextConfig;
