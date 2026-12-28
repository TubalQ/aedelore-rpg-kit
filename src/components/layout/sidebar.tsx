"use client";

import { useSidebarStore } from "@/stores/sidebar-store";
import { cn } from "@/lib/utils/cn";
import { useT } from "@/lib/i18n";
import { useSidebarDrawer } from "@/hooks/useSidebarDrawer";
import { SidebarNav } from "./sidebar-nav";

export function Sidebar() {
  const { t } = useT();
  const { collapsed, mobileOpen, setMobileOpen } = useSidebarStore();
  const mobileNav = useSidebarDrawer();

  return (
    <>
      {/* Mobile backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 md:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Mobile sidebar (overlay) */}
      {/* inert while closed: off-screen links must not be reachable by Tab or screen readers */}
      <aside
        ref={mobileNav}
        id="mobile-nav"
        aria-label={t("nav.menu")}
        role={mobileOpen ? "dialog" : undefined}
        aria-modal={mobileOpen ? true : undefined}
        inert={!mobileOpen}
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex flex-col border-r border-border bg-bg-surface transition-transform duration-200 w-60 md:hidden",
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <SidebarNav />
      </aside>

      {/* Desktop sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 hidden md:flex flex-col border-r border-border bg-bg-surface transition-all duration-200",
          collapsed ? "w-16" : "w-60"
        )}
      >
        <SidebarNav />
      </aside>
    </>
  );
}
