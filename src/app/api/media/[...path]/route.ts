import { NextRequest, NextResponse } from "next/server";
import { readFile } from "fs/promises";
import { join, normalize, extname } from "path";
import { withApi } from "@/lib/api/route-helpers";
import { uploadsDir } from "@/lib/api/uploads-dir";
import { MEDIA_HEADERS } from "@/lib/csp/policy";

// Serves uploaded media dynamically from the uploads volume.
// Reason: the static file serving of Next 16 (`next start`, public/) negative-caches
// 404 lookups for about 300s, so a JUST uploaded file under /uploads/ returns 404 until
// the cache lets go or the app restarts, which breaks player-uploaded avatars. This
// route reads the file on every request, so it shows at once. Public (allowlisted in proxy.ts).

const ROOT = uploadsDir();

// Raster images only. Every upload is re-encoded to WebP; an SVG is a document
// that can carry script, so one that reached the tree is not served.
const CONTENT_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
};

export const GET = withApi(async (
  _req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
): Promise<NextResponse> => {
  const { path: segments } = await params;
  const rel = normalize(segments.join("/"));
  const filePath = join(ROOT, rel);

  // Traversal guard: the resolved path must stay under ROOT.
  if (filePath !== ROOT && !filePath.startsWith(ROOT + "/")) {
    return NextResponse.json({ error: "Invalid path" }, { status: 400 });
  }

  const type = CONTENT_TYPES[extname(filePath).toLowerCase()];
  if (!type) {
    return NextResponse.json({ error: "Unsupported media type" }, { status: 400 });
  }

  const buf = await readFile(filePath).catch(() => null);
  if (!buf) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(buf), {
    headers: {
      ...MEDIA_HEADERS,
      "Content-Type": type,
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}, { gameData: false });
