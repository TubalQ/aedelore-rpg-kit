import { NextRequest, NextResponse } from "next/server";
import { HttpError, requireApiUser, withApi } from "@/lib/api/route-helpers";
import { readImageUpload } from "@/lib/api/image-upload";
import { mkdir, writeFile } from "fs/promises";
import { join } from "path";
import { WIKI_IMAGE_DIMENSION, WIKI_IMAGE_DIR, wikiImageName, wikiImageUrl } from "@/lib/uploads/webp.mjs";

const MAX_SIZE = 5 * 1024 * 1024; // 5MB upload; stored as WebP

export const POST = withApi(async (req: NextRequest): Promise<NextResponse> => {
  const user = await requireApiUser();
  if (!user.isAdmin) throw new HttpError(403, "Forbidden");
  const image = await readImageUpload(req, { maxBytes: MAX_SIZE, maxDimension: WIKI_IMAGE_DIMENSION });

  const filename = wikiImageName();
  const uploadDir = join(process.cwd(), "public", "uploads", WIKI_IMAGE_DIR);
  await mkdir(uploadDir, { recursive: true });
  await writeFile(join(uploadDir, filename), image.buffer);

  return NextResponse.json({ url: wikiImageUrl(filename) }, { status: 201 });
});
