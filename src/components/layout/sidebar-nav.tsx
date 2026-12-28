"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { getPublicSystem } from "@/systems/runtime";
import { useSidebarStore } from "@/stores/sidebar-store";
import { useT } from "@/lib/i18n";
import { ADMIN_NAV_ITEMS, NAV_ITEMS, isNavActive } from "@/lib/layout/nav-items";
import { PendingHint } from "@/components/ui/pending-hint";
import { SidebarLink } from "./sidebar-link";

/** What the sidebar holds, in the drawer and on the desktop: the name, the collapse button and the links. */
export function SidebarNav() {
  const { t } = useT();
  const pathname = usePathname();
  const { data: session } = useSession();
  const { collapsed, mobileOpen, toggle, setMobileOpen } = useSidebarStore();
  const showLabel = !collapsed || mobileOpen;

  return (
    <>
      <div className="flex h-16 items-center justify-between px-4 border-b border-border">
        {showLabel && (
          <Link prefetch={false} href="/dashboard" className="font-[family-name:var(--font-display)] text-xl font-bold text-accent-gold">
            {getPublicSystem().theme.name}
            <PendingHint />
          </Link>
        )}
        <button
          onClick={() => {
            if (mobileOpen) {
              setMobileOpen(false);
            } else {
              toggle();
            }
          }}
          className="p-2 rounded-md text-text-muted hover:text-text-base hover:bg-bg-elevated transition-colors"
          aria-label={mobileOpen ? t("sidebar.collapse") : collapsed ? t("sidebar.expand") : t("sidebar.collapse")}
        >
          {mobileOpen ? <X size={18} /> : collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
      </div>

      <nav className="flex-1 py-4 space-y-1 px-2 overflow-y-auto">
        {NAV_ITEMS.map((item) => (
          <SidebarLink
            key={item.href}
            href={item.href}
            label={t(item.labelKey)}
            icon={item.icon}
            active={isNavActive(pathname, item)}
            showLabel={showLabel}
            external={item.external}
          />
        ))}
        {session?.user?.isAdmin && (
          <>
            <div className="h-px bg-border mx-3 my-2" />
            {ADMIN_NAV_ITEMS.map((item) => (
              <SidebarLink
                key={item.href}
                href={item.href}
                label={t(item.labelKey)}
                icon={item.icon}
                active={isNavActive(pathname, item)}
                showLabel={showLabel}
              />
            ))}
          </>
        )}
      </nav>
    </>
  );
}
