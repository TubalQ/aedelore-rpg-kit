import { stat } from "node:fs/promises";
import { join } from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { HttpError, withApi } from "@/lib/api/route-helpers";
import { uploadsDir } from "@/lib/api/uploads-dir";
import { countBookDownload } from "@/lib/db/queries/book-downloads";
import { loggableError } from "@/lib/db/loggable-error";
import { BookFileSchema } from "@/lib/schemas/system-data";
import { parseLocale } from "@/lib/i18n/locale-cookie";
import { BASE_LOCALE } from "@/lib/i18n/locales";
import { bookFor } from "@/lib/landing/landing";
import { loadActiveSystem } from "@/systems/load";

export const dynamic = "force-dynamic";

/**
 * The book the landing page offers, free and without an account.
 * Adds one to the day's number for the language and sends the browser on to
 * the file under uploads/book/, which is named in the landing's game data:
 * with ?lang= the edition in that language, else the English one (bookFor).
 * With ?sheet=1 it leads to that edition's printable character sheet instead,
 * which is not counted: the number is the book's. The file itself is served
 * by Next's static handler, so the browser knows its size and can resume:
 * Next strips Content-Length from a route's own answer. A number that cannot
 * be saved never stops the download.
 */
export const GET = withApi(async (req: NextRequest): Promise<NextResponse> => {
  const { landing } = await loadActiveSystem();
  if (!landing.book) throw new HttpError(404, "Not found");
  const query = req.nextUrl.searchParams;
  const shown = bookFor(landing.book, parseLocale(query.get("lang") ?? undefined) ?? BASE_LOCALE);
  const sheet = query.get("sheet") === "1";
  const name = BookFileSchema.safeParse(sheet ? shown.edition?.sheet?.file : shown.file);
  if (!name.success) throw new HttpError(404, "Not found");
  const file = await stat(join(uploadsDir(), "book", name.data)).catch(() => null);
  if (!file?.isFile()) throw new HttpError(404, "Not found");

  // Next answers HEAD with this handler too: a question about the file, not a download.
  if (req.method !== "HEAD" && !sheet) {
    await countBookDownload(shown.lang).catch((err: unknown) => console.error("[book] the download was not counted", loggableError(err)));
  }
  // A path, not a whole address: behind the proxy the request's host is the container's.
  return new NextResponse(null, { status: 307, headers: { Location: `/uploads/book/${name.data}`, "Cache-Control": "no-store" } });
}, { gameData: false });
