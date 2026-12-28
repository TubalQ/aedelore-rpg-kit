"use client";

import { useLinkStatus } from "next/link";
import { cn } from "@/lib/utils/cn";

/**
 * A thin bar at the top of the screen while the `<Link>` it sits in waits for
 * its route. The app's links have
 * `prefetch={false}`, so a static route shows no loading.tsx and the old page
 * stood still without a sign that the click was taken. Fixed position, always
 * rendered, so it never shifts the layout (Next's guidance for
 * `useLinkStatus`). Must be a descendant of a `<Link>`.
 */
export function PendingHint(): React.ReactElement {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5 bg-accent-gold transition-opacity duration-150",
        pending ? "opacity-100 animate-pulse" : "opacity-0",
      )}
    />
  );
}
