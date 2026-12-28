import type { NextRequest } from "next/server";
import sharp, { type Metadata } from "sharp";
import { CodedHttpError, HttpError } from "@/lib/api/http-error";
import { ACCEPTED_FORMATS, MAX_INPUT_PIXELS, encodeWebp } from "@/lib/uploads/webp.mjs";

export { MAX_INPUT_PIXELS };

// Shared handling for image uploads (avatars, wiki images).
//  - The declared Content-Length is checked BEFORE the body is parsed, so an
//    oversized request is refused without being buffered in memory.
//  - The format is read from the file's own bytes (sharp), never from the
//    client-supplied MIME type.
//  - Every image is re-encoded to WebP with a size cap: metadata (EXIF, GPS) is
//    dropped, anything that is not a real image fails, and stored files stay small.
//  - The decoded size is capped: a small PNG of one colour can claim
//    tens of thousands of pixels a side, and sharp's own ceiling (about 268
//    megapixels) would decode it into more memory than the container has.

const MULTIPART_OVERHEAD = 64 * 1024;

export interface ProcessedImage {
  buffer: Buffer;
  extension: "webp";
}

export async function readImageUpload(
  req: NextRequest,
  options: { maxBytes: number; maxDimension: number; /** Keep GIF/WebP animation (off for portraits). */ animated?: boolean },
): Promise<ProcessedImage> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  const maxMb = Math.round(options.maxBytes / 1024 / 1024);
  if (declared > options.maxBytes + MULTIPART_OVERHEAD) {
    throw new CodedHttpError(413, "imageTooLarge", { max: maxMb });
  }

  let file: FormDataEntryValue | null;
  try {
    file = (await req.formData()).get("file");
  } catch {
    throw new HttpError(400, "Expected a multipart form with a file");
  }
  if (!(file instanceof File)) throw new HttpError(400, "No file provided");
  if (file.size > options.maxBytes) {
    throw new CodedHttpError(413, "imageTooLarge", { max: maxMb });
  }

  const input = Buffer.from(await file.arrayBuffer());
  let meta: Metadata | undefined;
  try {
    // No pixel limit here: it would make an oversized image look like no image.
    meta = await sharp(input, { limitInputPixels: false }).metadata();
  } catch {
    meta = undefined;
  }
  const format = meta?.format;
  if (!meta || !format || !ACCEPTED_FORMATS.includes(format)) {
    throw new CodedHttpError(400, "imageInvalid");
  }

  const animated = (options.animated ?? true) && (format === "gif" || format === "webp");
  // metadata() reads only the header, so this is known before anything is decoded.
  const pixels = (meta.width ?? 0) * (meta.height ?? 0) * (animated ? (meta.pages ?? 1) : 1);
  if (pixels > MAX_INPUT_PIXELS) {
    throw new CodedHttpError(413, "imageTooManyPixels", { max: MAX_INPUT_PIXELS / 1_000_000 });
  }
  // metadata() reads only the header. A file with a valid header and broken
  // pixel data (bad CRC, truncated) fails here, and that is the uploader's
  // file, not a server error.
  let buffer: Buffer;
  try {
    buffer = await encodeWebp(input, { maxDimension: options.maxDimension, animated });
  } catch {
    throw new CodedHttpError(400, "imageDamaged");
  }
  return { buffer, extension: "webp" };
}
