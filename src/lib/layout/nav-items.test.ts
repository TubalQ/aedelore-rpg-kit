import { describe, expect, it } from "vitest";
import { ADMIN_NAV_ITEMS, NAV_ITEMS, forumNavItems, isNavActive } from "./nav-items";

describe("isNavActive", () => {
  it("marks a link on its own address and on the pages under it", () => {
    expect(isNavActive("/campaigns", { href: "/campaigns" })).toBe(true);
    expect(isNavActive("/campaigns/12/sessions", { href: "/campaigns" })).toBe(true);
  });

  it("does not mark a link whose address only begins the same way", () => {
    expect(isNavActive("/wiki-admin", { href: "/wiki" })).toBe(false);
    expect(isNavActive("/settings-admin", { href: "/settings" })).toBe(false);
  });

  it("marks an exact link only on its own address", () => {
    expect(isNavActive("/settings-admin", { href: "/settings-admin", exact: true })).toBe(true);
    expect(isNavActive("/settings-admin/x", { href: "/settings-admin", exact: true })).toBe(false);
  });

  it("keeps the admin links as they were: the wiki and game system admins with their pages, the others exact", () => {
    expect(ADMIN_NAV_ITEMS.map((i) => [i.href, isNavActive(i.href + "/x", i)])).toEqual([
      ["/wiki-admin", true],
      ["/system-admin", true],
      ["/settings-admin", false],
      ["/ui-text-admin", false],
      ["/published-campaigns", true],
    ]);
    expect(NAV_ITEMS.every((i) => !i.exact)).toBe(true);
  });

  it("has Färdiga kampanjer for everyone after the campaigns, and Publicerade kampanjer for the admin", () => {
    const hrefs = NAV_ITEMS.map((i) => i.href);
    expect(hrefs.indexOf("/ready-campaigns")).toBe(hrefs.indexOf("/campaigns") + 1);
    expect(ADMIN_NAV_ITEMS.find((i) => i.href === "/published-campaigns")?.labelKey).toBe("sidebar.publishedCampaigns");
    expect(NAV_ITEMS.some((i) => i.href === "/published-campaigns")).toBe(false);
  });

  it("never marks the forum, which is another program on the same site", () => {
    expect(isNavActive("/forum", { href: "/forum", external: true })).toBe(false);
  });
});

describe("forumNavItems", () => {
  it("has no forum link when the installation has no forum", () => {
    expect(forumNavItems(null)).toEqual([]);
  });

  it("has one plain link to the forum's address otherwise", () => {
    expect(forumNavItems("/forum").map((i) => [i.href, i.labelKey, i.external])).toEqual([["/forum", "sidebar.forum", true]]);
  });
});
