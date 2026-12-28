"use client";

import { useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { useDialogFocus } from "@/hooks/useDialogFocus";

interface PlanDialogProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}

/** A modal dialog over the planning view: focus held in it, Escape and the backdrop close it. */
export function PlanDialog({ title, subtitle, onClose, children }: PlanDialogProps) {
  const { t } = useT();
  const dialog = useRef<HTMLDivElement>(null);
  useDialogFocus(dialog, true, onClose);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-lg flex-col gap-3 overflow-y-auto rounded-t-2xl border border-border bg-bg-surface p-5 sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-bold text-text-base">{title}</h2>
            {subtitle && <p className="text-xs text-text-faint">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label={t("common.close")} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text-muted hover:text-text-base">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
