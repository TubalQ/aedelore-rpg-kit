"use client";

import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { PendingHint } from "@/components/ui/pending-hint";

/** A link in the sidebar: the icon, and the label when the sidebar is wide (a tooltip otherwise). */
export function SidebarLink({
  href,
  label,
  icon: Icon,
  active,
  showLabel,
  external = false,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  showLabel: boolean;
  /** Another program on the same site: a plain link, since the app's router does not know the address. */
  external?: boolean;
}) {
  const className = cn(
    "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
    active
      ? "bg-accent-gold/10 text-accent-gold"
      : "text-text-muted hover:text-text-base hover:bg-bg-elevated"
  );
  const title = showLabel ? undefined : label;
  const content = (
    <>
      <Icon size={20} className="shrink-0" />
      {showLabel && <span>{label}</span>}
    </>
  );
  if (external) {
    return <a href={href} className={className} title={title}>{content}</a>;
  }
  return (
    <Link prefetch={false} href={href} className={className} title={title}>
      {content}
      <PendingHint />
    </Link>
  );
}
