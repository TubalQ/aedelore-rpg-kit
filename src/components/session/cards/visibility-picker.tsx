"use client";

import { useRef, useState } from "react";
import { Eye, EyeOff, Users, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { VISIBLE_TO_ALL } from "@/lib/schemas/session";
import type { Holders } from "@/lib/session/give";
import { shownTo, type Visibility } from "@/lib/session/visibility";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { VisibilityChoice } from "./visibility-choice";
import { useVisibilityRoster } from "./visibility-roster";

interface VisibilityPickerProps {
  /** The card's visibleTo and the ids behind its names. */
  value: Visibility;
  /** Who holds the card's item: they see it, also when it is the DM's only. */
  holders?: Holders;
  disabled: boolean;
  onChange: (next: Visibility) => void;
}

/**
 * Who sees a card. The chip says who does: an open eye in green
 * when every player does, the names in blue when the DM and some characters
 * do, a struck eye in purple when only the DM does. It opens a dialog with
 * Everyone, DM only and Chosen characters; a change is saved like any edit.
 */
export function VisibilityPicker({ value, holders, disabled, onChange }: VisibilityPickerProps) {
  const { t } = useT();
  const roster = useVisibilityRoster();
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  // Opened on top of a panel that is a dialog too, it alone answers Escape and Tab.
  useDialogFocus(dialog, open, () => setOpen(false));

  const seen = shownTo(value, holders?.givenTo);
  const everyone = seen === VISIBLE_TO_ALL;
  const label = everyone ? t("visibility.all") : seen.length > 0 ? t("visibility.dmAnd", { names: seen.join(", ") }) : t("visibility.dmOnly");
  const Icon = everyone ? Eye : seen.length > 0 ? Users : EyeOff;
  const tone = everyone
    ? "border-accent-green/40 bg-accent-green/10 text-accent-green"
    : seen.length > 0
      ? "border-accent-blue/40 bg-accent-blue/10 text-accent-blue"
      : "border-accent-purple/40 bg-accent-purple/10 text-accent-purple";

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${t("visibility.title")}: ${label}`}
        title={t("visibility.hint")}
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        className={`flex min-w-0 max-w-48 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium shrink-0 pointer-coarse:min-h-11 pointer-coarse:px-2.5 ${tone} disabled:opacity-50`}
      >
        <Icon size={11} aria-hidden="true" className="shrink-0" />
        <span className="truncate">{label}</span>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center"
          onClick={(e) => {
            e.stopPropagation();
            setOpen(false);
          }}>
          <div ref={dialog} role="dialog" aria-modal="true" aria-label={t("visibility.title")}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85vh] w-full max-w-sm flex-col gap-3 overflow-y-auto rounded-t-2xl border border-border bg-bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-left font-normal sm:rounded-2xl">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-lg font-semibold text-text-base">{t("visibility.title")}</h3>
              <button type="button" onClick={() => setOpen(false)} aria-label={t("common.close")}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-text-muted hover:text-text-base">
                <X size={18} />
              </button>
            </div>
            <VisibilityChoice value={value} roster={roster} holders={holders} disabled={disabled} onChange={onChange} onPicked={() => setOpen(false)} />
            <button type="button" onClick={() => setOpen(false)} className="min-h-11 rounded-lg bg-accent-gold px-4 text-sm font-semibold text-bg-base">
              {t("common.done")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
