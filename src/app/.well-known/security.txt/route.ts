import { getSettings } from "@/lib/db/queries/app-settings";
import { publicOrigin, securityTxt } from "@/lib/security-txt";

export const dynamic = "force-dynamic";

/**
 * RFC 9116 security.txt. Without a contact address in the instance settings
 * there is nothing to say, and the file is missing (404).
 */
export async function GET(req: Request): Promise<Response> {
  const { contactEmail } = await getSettings();
  if (!contactEmail) {
    return new Response("Not found\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  const body = securityTxt({ contactEmail, origin: publicOrigin(process.env.AUTH_URL, req), now: new Date() });
  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      // A day: Expires moves with each answer and stays about a year ahead.
      "Cache-Control": "public, max-age=86400",
    },
  });
}
