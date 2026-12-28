import { T } from "@/components/ui/t";
import { FORUM_URL } from "@/lib/layout/nav-items";

/**
 * The forum's line in the public pages' footer, or nothing when the
 * installation has no forum. A plain link: the forum is another program on
 * the same site, so the app's router does not know the address.
 */
export function ForumFooterLink() {
  if (!FORUM_URL) return null;
  return (
    <p className="mt-3 text-sm">
      <a href={FORUM_URL} className="text-text-muted hover:text-accent-gold hover:underline"><T k="sidebar.forum" /></a>
    </p>
  );
}
