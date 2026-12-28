import { headers } from "next/headers";
import { publicOrigin } from "@/lib/security-txt";

/** The app's public origin for the addresses search engines read: AUTH_URL's, else the request's. */
export async function siteOrigin(): Promise<string> {
  const requestHeaders = await headers();
  return publicOrigin(process.env.AUTH_URL, { url: `http://${requestHeaders.get("host") ?? "localhost"}`, headers: requestHeaders });
}
