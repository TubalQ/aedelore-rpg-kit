// The wiki takes only images uploaded to the site itself.
// The Content-Security-Policy lets pages load images from the app, data: and
// blob: (img-src in src/lib/csp/policy.ts), so a picture from another origin
// would show broken once the policy is enforced. Uploads come back as
// /api/media/wiki/... (src/app/api/wiki/admin/upload); older ones live under
// /uploads/. Both are on the app's own origin.

/**
 * The src to store for an image address typed into the wiki editor, or null
 * when the image is not on `origin`. A same-origin address is kept as a path,
 * so the page shows the same image on every host the site runs on.
 */
export function ownImageSrc(raw: string, origin: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(text, origin);
  } catch {
    return null;
  }
  // data:, blob: and javascript: URLs have the origin "null" and fail here too.
  if (url.origin !== origin) return null;
  return url.pathname + url.search + url.hash;
}

/**
 * Pasted HTML with every image that is not on `origin` taken out, and how many
 * went. Pasting is the other way an image gets into the editor. Runs in the
 * browser (DOMParser).
 */
export function dropForeignImages(html: string, origin: string): { html: string; dropped: number } {
  const doc = new DOMParser().parseFromString(html, "text/html");
  let dropped = 0;
  for (const img of Array.from(doc.querySelectorAll("img"))) {
    const src = ownImageSrc(img.getAttribute("src") ?? "", origin);
    if (src) {
      img.setAttribute("src", src);
    } else {
      img.remove();
      dropped++;
    }
  }
  return dropped ? { html: doc.body.innerHTML, dropped } : { html, dropped };
}
