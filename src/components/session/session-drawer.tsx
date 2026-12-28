"use client";

import type { ReactNode, RefObject } from "react";
import { useT } from "@/lib/i18n";

interface SessionDrawerProps {
  drawerRef: RefObject<HTMLDivElement | null>;
  onClose: () => void;
  children: ReactNode;
}

/** The session panel as a drawer over the play view; a click outside closes it. */
export function SessionDrawer({ drawerRef, onClose, children }: SessionDrawerProps) {
  const { t } = useT();
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/50" onClick={onClose}>
      <div ref={drawerRef} role="dialog" aria-modal="true" aria-label={t("plan.sessionButton")}
        className="flex h-full w-full flex-col border-l border-border bg-bg-surface sm:w-[32rem]" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}
