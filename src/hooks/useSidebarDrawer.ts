"use client";

import { useEffect, useRef, type RefObject } from "react";
import { usePathname } from "next/navigation";
import { useSidebarStore } from "@/stores/sidebar-store";
import { useDialogFocus } from "@/hooks/useDialogFocus";

/**
 * The sidebar's behaviour: reads the stored collapsed state, and the mobile
 * drawer keeps focus while open, closes on a new page and on Escape. Gives the
 * ref for the drawer.
 */
export function useSidebarDrawer(): RefObject<HTMLElement | null> {
  const pathname = usePathname();
  const { mobileOpen, setMobileOpen, hydrate } = useSidebarStore();

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  // The open mobile drawer keeps keyboard focus, and gives it back to the menu button.
  const mobileNav = useRef<HTMLElement>(null);
  useDialogFocus(mobileNav, mobileOpen);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname, setMobileOpen]);

  // Escape closes the mobile drawer.
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen, setMobileOpen]);

  return mobileNav;
}
