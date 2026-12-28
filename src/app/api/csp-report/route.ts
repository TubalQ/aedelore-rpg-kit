import { NextRequest, NextResponse } from "next/server";
import { HttpError, withApi } from "@/lib/api/route-helpers";
import { clientIp, createRateLimiter } from "@/lib/api/rate-limit";
import { readTextUpTo } from "@/lib/api/read-body";
import { MAX_REPORT_BYTES, formatViolation, parseCspReport } from "@/lib/csp/report";

// Where browsers post Content-Security-Policy violations (src/lib/csp/policy.ts).
// Public: the browser sends no credentials with a report, and violations happen
// on signed-out pages too. Each violation becomes one short log line, nothing
// is stored. A page with a broken policy can fire a report per element, so each
// IP has a small budget and the log as a whole a ceiling.
const perIpLimited = createRateLimiter(20, 60_000);
const logLimited = createRateLimiter(200, 60_000);

async function readReport(req: NextRequest): Promise<unknown> {
  // Counted in bytes while the stream is read, so a chunked body with no
  // Content-Length stops at the limit too.
  let body: string | null;
  try {
    body = await readTextUpTo(req, MAX_REPORT_BYTES);
  } catch {
    throw new HttpError(400, "Could not read the report");
  }
  if (body === null) throw new HttpError(413, "Report too large");
  try {
    return JSON.parse(body);
  } catch {
    throw new HttpError(400, "Malformed JSON body");
  }
}

export const POST = withApi(async (req: NextRequest): Promise<NextResponse> => {
  if (perIpLimited(clientIp(req))) throw new HttpError(429, "Too many reports");
  const violations = parseCspReport(await readReport(req));
  if (!violations) throw new HttpError(400, "Not a CSP violation report");

  let logged = 0;
  for (const violation of violations) {
    if (logLimited("all")) break;
    console.warn(formatViolation(violation));
    logged++;
  }
  return NextResponse.json({ ok: true, logged });
}, { gameData: false });
