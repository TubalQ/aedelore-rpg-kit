// How an uploaded picture becomes the stored WebP, in one place for the app's
// upload routes (src/lib/api/image-upload.ts, the wiki upload route) and the
// operator's wiki-image command (scripts/admin.mjs), so a picture placed by
// the operator is stored exactly as one uploaded in the wiki editor.
import { randomUUID } from "node:crypto";
import sharp from "sharp";

/** Formats an upload may have, read from the file's own bytes. */
export const ACCEPTED_FORMATS = Object.freeze(["jpeg", "png", "gif", "webp"]);
/** Pixels an upload may decode to, all frames of an animation together. A 5 MB photo stays well under it. */
export const MAX_INPUT_PIXELS = 40_000_000;
export const WEBP_QUALITY = 82;
/** The longest side of a wiki picture. */
export const WIKI_IMAGE_DIMENSION = 2400;
/**
 * The longest side of a full-size copy that a wiki picture can link to, such
 * as the world map. Only the operator's wiki-image command makes one; the
 * editor's upload stays at WIKI_IMAGE_DIMENSION.
 */
export const WIKI_FULL_IMAGE_DIMENSION = 8192;
/** Pixels a picture for a full-size copy may decode to: one full-size square. */
export const WIKI_FULL_INPUT_PIXELS = WIKI_FULL_IMAGE_DIMENSION * WIKI_FULL_IMAGE_DIMENSION;
/** The folder under the uploads folder that wiki pictures go to. */
export const WIKI_IMAGE_DIR = "wiki";

/**
 * Re-encodes a picture as WebP within maxDimension a side: turned upright,
 * metadata (EXIF, GPS) dropped, never enlarged. maxInputPixels bounds the
 * decoded size (MAX_INPUT_PIXELS unless the caller is the operator).
 */
export function encodeWebp(input, { maxDimension, animated, maxInputPixels = MAX_INPUT_PIXELS }) {
  return sharp(input, { animated, limitInputPixels: maxInputPixels })
    .rotate()
    .resize({ width: maxDimension, height: maxDimension, fit: "inside", withoutEnlargement: true })
    .webp({ quality: WEBP_QUALITY })
    .toBuffer();
}

/** A new, unique file name for a wiki picture. */
export function wikiImageName(now = Date.now(), id = randomUUID()) {
  return `wiki-${now}-${id.slice(0, 8)}.webp`;
}

/**
 * The address a wiki page uses for a wiki picture. The dynamic media route,
 * not the static /uploads path: Next negative-caches 404s for static files for
 * about 300 s, so a picture just written under /uploads/ would 404 until that
 * expires, while /api/media reads the file from disk on every request.
 */
export function wikiImageUrl(name) {
  return `/api/media/${WIKI_IMAGE_DIR}/${name}`;
}
