import {
  Home,
  Users,
  Swords,
  BookOpen,
  Settings,
  Trash2,
  ShieldCheck,
  Languages,
  LibraryBig,
  ScrollText,
  MessagesSquare,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { TranslationKey } from "@/lib/i18n";

export type NavItem = {
  href: string;
  labelKey: TranslationKey;
  icon: LucideIcon;
  /** Active only on the address itself, not on the pages under it. */
  exact?: boolean;
  /** Another program on the same site (the forum): a plain link, never marked as the page the user is on. */
  external?: boolean;
};

/**
 * The forum's address, or null when the installation has none. The forum is
 * a separate program on the same site (for example Flarum at /forum), so the
 * address is set when the image is built (the build argument
 * NEXT_PUBLIC_FORUM_URL) and not written in the code.
 */
export const FORUM_URL: string | null = process.env.NEXT_PUBLIC_FORUM_URL || null;

/** The forum's link in the sidebar: none when the installation has no forum. */
export function forumNavItems(url: string | null): NavItem[] {
  return url ? [{ href: url, labelKey: "sidebar.forum", icon: MessagesSquare, external: true }] : [];
}

/** The app's start page; also the landing page's way in for a signed-in visitor. */
export const HOME_NAV_ITEM: NavItem = { href: "/dashboard", labelKey: "sidebar.home", icon: Home };

export const NAV_ITEMS: NavItem[] = [
  HOME_NAV_ITEM,
  { href: "/characters", labelKey: "sidebar.characters", icon: Users },
  { href: "/campaigns", labelKey: "sidebar.campaigns", icon: Swords },
  { href: "/ready-campaigns", labelKey: "sidebar.readyCampaigns", icon: LibraryBig },
  { href: "/wiki", labelKey: "sidebar.wiki", icon: BookOpen },
  ...forumNavItems(FORUM_URL),
  { href: "/trash", labelKey: "sidebar.trash", icon: Trash2 },
  { href: "/settings", labelKey: "sidebar.settings", icon: Settings },
];

/** The links only an admin sees, under a line below the others. */
export const ADMIN_NAV_ITEMS: NavItem[] = [
  { href: "/wiki-admin", labelKey: "sidebar.wikiAdmin", icon: ShieldCheck },
  { href: "/system-admin", labelKey: "nav.gameSystem", icon: Swords },
  { href: "/settings-admin", labelKey: "nav.instanceSettings", icon: Settings, exact: true },
  { href: "/ui-text-admin", labelKey: "nav.uiText", icon: Languages, exact: true },
  { href: "/published-campaigns", labelKey: "sidebar.publishedCampaigns", icon: ScrollText },
];

/** Whether the sidebar marks `item` as the page the user is on. */
export function isNavActive(pathname: string, item: Pick<NavItem, "href" | "exact" | "external">): boolean {
  if (item.external) return false;
  if (pathname === item.href) return true;
  return !item.exact && pathname.startsWith(item.href + "/");
}
