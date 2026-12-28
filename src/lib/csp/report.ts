import { z } from "zod";

// Violation reports posted to /api/csp-report, in the two shapes browsers send:
//   application/csp-report      { "csp-report": { "violated-directive", ... } }  (report-uri)
//   application/reports+json    [ { type: "csp-violation", body: { ... } } ]     (Reporting API)
// Both become one short CspViolation for the log. The fields are read
// tolerantly (a browser leaves out what it does not know), and every value is
// cut down before it is logged: a URL keeps its origin and path but loses the
// query and fragment (sign-in callbacks carry codes there), control characters
// go, and nothing is longer than MAX_FIELD.

const MAX_FIELD = 200;
/** A report is a few hundred bytes; a batch of them stays far below this. */
export const MAX_REPORT_BYTES = 64 * 1024;
/** Violations logged from one request, so one batch cannot flood the log. */
const MAX_PER_REQUEST = 10;

const text = z.string().optional().catch(undefined);
const line = z.number().int().nonnegative().optional().catch(undefined);

const LegacyBody = z.object({
  "document-uri": text,
  "violated-directive": text,
  "effective-directive": text,
  "blocked-uri": text,
  "source-file": text,
  "line-number": line,
  disposition: text,
});
const LegacyReport = z.object({ "csp-report": LegacyBody });

const ReportingBody = z.object({
  documentURL: text,
  effectiveDirective: text,
  blockedURL: text,
  sourceFile: text,
  lineNumber: line,
  disposition: text,
});
const ReportingEntry = z.object({ type: z.string(), url: text, body: ReportingBody });
const ReportingBatch = z.array(z.unknown()).max(100);

export interface CspViolation {
  directive: string;
  blocked: string;
  document: string;
  source: string | null;
  disposition: string;
}

/** "inline", "eval" and other keywords stay as they are; a URL loses query and fragment. */
export function redactUrl(raw: string | undefined): string {
  if (!raw) return "";
  const cleaned = raw.replace(/\p{Cc}/gu, "");
  try {
    const url = new URL(cleaned);
    const kept = url.protocol === "http:" || url.protocol === "https:" ? url.origin + url.pathname : url.protocol;
    return kept.slice(0, MAX_FIELD);
  } catch {
    return cleaned.split(/[?#]/)[0].slice(0, MAX_FIELD);
  }
}

function field(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? "").replace(/\p{Cc}/gu, "").trim();
  return cleaned ? cleaned.slice(0, MAX_FIELD) : fallback;
}

function sourceOf(file: string | undefined, lineNumber: number | undefined): string | null {
  const name = redactUrl(file);
  if (!name) return null;
  return lineNumber === undefined ? name : `${name}:${lineNumber}`;
}

function documentPath(raw: string | undefined): string {
  if (!raw) return "";
  try {
    return new URL(raw).pathname.slice(0, MAX_FIELD);
  } catch {
    return redactUrl(raw);
  }
}

/**
 * The violations in a parsed report body, at most MAX_PER_REQUEST. Null when
 * the body is in neither shape (the route answers 400).
 */
export function parseCspReport(body: unknown): CspViolation[] | null {
  const legacy = LegacyReport.safeParse(body);
  if (legacy.success) {
    const r = legacy.data["csp-report"];
    return [{
      // effective-directive is the bare name; violated-directive can be the whole directive.
      directive: field(r["effective-directive"] ?? r["violated-directive"]?.split(" ")[0], "unknown"),
      blocked: redactUrl(r["blocked-uri"]) || "unknown",
      document: documentPath(r["document-uri"]),
      source: sourceOf(r["source-file"], r["line-number"]),
      disposition: field(r.disposition, "unknown"),
    }];
  }

  const batch = ReportingBatch.safeParse(body);
  if (!batch.success) return null;
  const violations: CspViolation[] = [];
  for (const item of batch.data) {
    const entry = ReportingEntry.safeParse(item);
    if (!entry.success || entry.data.type !== "csp-violation") continue;
    const b = entry.data.body;
    violations.push({
      directive: field(b.effectiveDirective, "unknown"),
      blocked: redactUrl(b.blockedURL) || "unknown",
      document: documentPath(b.documentURL ?? entry.data.url),
      source: sourceOf(b.sourceFile, b.lineNumber),
      disposition: field(b.disposition, "unknown"),
    });
    if (violations.length >= MAX_PER_REQUEST) break;
  }
  return violations;
}

/** One log line per violation. */
export function formatViolation(v: CspViolation): string {
  const source = v.source ? ` source=${v.source}` : "";
  return `[csp] ${v.disposition} ${v.directive} blocked=${v.blocked} page=${v.document || "?"}${source}`;
}
