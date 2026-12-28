import DOMPurify from "isomorphic-dompurify";

// Wiki HTML went through DOMPurify's defaults, which keep <style> (rules
// for the whole page), form controls (a fake sign-in form) and any inline
// style, including position:fixed (a layer over the whole page). Only admins
// write the wiki, but its pages are public. The wiki content uses none of the
// forbidden tags; it does use position:relative/absolute for its timelines,
// so only fixed and sticky are taken out.
const FORBID_TAGS = ["style", "form", "input", "button", "textarea", "select", "option"];
const PAGE_LEVEL_POSITION = /position\s*:\s*(fixed|sticky)\s*(!important)?\s*;?/gi;

function withoutPageLevelPosition<T>(run: () => T): T {
  DOMPurify.addHook("uponSanitizeAttribute", (_node, data) => {
    if (data.attrName === "style") data.attrValue = data.attrValue.replace(PAGE_LEVEL_POSITION, "");
  });
  try {
    return run();
  } finally {
    DOMPurify.removeHook("uponSanitizeAttribute");
  }
}

export function sanitizeWikiHtml(html: string): string {
  return withoutPageLevelPosition(() => DOMPurify.sanitize(html, { FORBID_TAGS }));
}

/**
 * The same cleaning as sanitizeWikiHtml, as a DOM to work on before it is
 * serialized (lib/wiki/prepare.ts): serializeWikiFragment of it gives the
 * same HTML as sanitizeWikiHtml, byte for byte.
 */
export function sanitizeWikiFragment(html: string): DocumentFragment {
  return withoutPageLevelPosition(() => DOMPurify.sanitize(html, { FORBID_TAGS, RETURN_DOM_FRAGMENT: true }));
}

/** A fragment's HTML, serialized as DOMPurify serializes its string output. */
export function serializeWikiFragment(fragment: DocumentFragment): string {
  const box = fragment.ownerDocument.createElement("div");
  box.append(fragment);
  return box.innerHTML;
}
