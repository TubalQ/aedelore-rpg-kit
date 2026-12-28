import { cookies } from "next/headers";
import { GM_NOTICE_COOKIE, GM_NOTICE_READ_ON } from "@/lib/wiki/gm-notice";

/**
 * Whether the reader has read on past the spoiler notice of the book of this
 * request. The browser sends the cookie only for the book it was set on.
 */
export async function hasReadOnPastGmNotice(): Promise<boolean> {
  return (await cookies()).get(GM_NOTICE_COOKIE)?.value === GM_NOTICE_READ_ON;
}
