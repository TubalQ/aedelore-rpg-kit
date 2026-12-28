import { LOCALES } from "@/lib/schemas/locale";
// /.well-known/security.txt (RFC 9116): where to report a security
// problem. Contact is the instance's contact address, Expires is counted from
// the request, so the file never goes stale, and Policy points at /privacy.

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export const SECURITY_TXT_PATH = "/.well-known/security.txt";

export interface SecurityTxtInput {
  /** app_settings.contactEmail */
  contactEmail: string;
  /** The app's public origin, such as https://example.org. */
  origin: string;
  now: Date;
}

/** The file's text: one field per line, CRLF-free as RFC 9116 allows. */
export function securityTxt({ contactEmail, origin, now }: SecurityTxtInput): string {
  const expires = new Date(now.getTime() + YEAR_MS).toISOString().replace(/\.\d{3}Z$/, "Z");
  return [
    `Contact: mailto:${contactEmail}`,
    `Expires: ${expires}`,
    `Preferred-Languages: ${LOCALES.join(", ")}`,
    `Policy: ${new URL("/privacy", origin).href}`,
    `Canonical: ${new URL(SECURITY_TXT_PATH, origin).href}`,
    "",
  ].join("\n");
}

/**
 * The public origin the file names: AUTH_URL's, which is the address people
 * use, else the request's own (behind Traefik, the forwarded host and scheme).
 */
export function publicOrigin(authUrl: string | undefined, req: { url: string; headers: Headers }): string {
  if (authUrl) {
    try {
      return new URL(authUrl).origin;
    } catch {
      // Not a URL: fall back to the request.
    }
  }
  const host = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (host) return `${proto === "http" ? "http" : "https"}://${host}`;
  return new URL(req.url).origin;
}
