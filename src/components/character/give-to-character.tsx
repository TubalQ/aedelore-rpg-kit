"use client";

import { useEffect, useRef, useState } from "react";
import { Gift, X } from "lucide-react";
import { tClass, tRace, useT } from "@/lib/i18n";
import { focusableIn, useDialogFocus } from "@/hooks/useDialogFocus";
import type { GiveRecipient, SheetGive } from "@/hooks/usePlayerGive";
import type { PlayerGiveItem } from "@/lib/schemas/character";

interface GiveToCharacterProps {
  /** The item's name, as the player sees it. */
  what: string;
  give: SheetGive;
  /** The item to send; `count` is set for a stack. */
  item: (count: number | undefined) => PlayerGiveItem;
  /** A stack's size: the confirmation asks how many (the whole stack by default). */
  stack?: number;
}

/**
 * "Give": the player picks another character of the campaign, then confirms
 * naming the item and the recipient. The item moves at once; there is
 * no accept step and no way back for the giver.
 */
export function GiveToCharacter({ what, give, item, stack }: GiveToCharacterProps) {
  const { t, locale } = useT();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState<GiveRecipient | null>(null);
  // The count field's text: a stack is given only with a whole number from 1
  // to the stack's size, never a silently corrected one.
  const [count, setCount] = useState(String(stack ?? 1));
  const countValue = /^\d+$/.test(count.trim()) ? Number(count.trim()) : NaN;
  const asksCount = stack != null && stack > 1;
  const countValid = !asksCount || (countValue >= 1 && countValue <= stack);
  const dialog = useRef<HTMLDivElement>(null);
  const close = (): void => setOpen(false);
  useDialogFocus(dialog, open, close);
  // Between the two steps the button that had focus unmounts, and focus would
  // drop to the page: move it to the new step's first control.
  useEffect(() => {
    const root = dialog.current;
    if (!root || root.contains(document.activeElement)) return;
    (root.querySelector<HTMLElement>("[data-autofocus]") ?? focusableIn(root)[0])?.focus();
  }, [to]);

  function start() {
    setTo(null);
    setCount(String(stack ?? 1));
    setOpen(true);
  }

  async function confirm() {
    if (!to || !countValid) return;
    // Part of a stack names its count; the whole stack is sent without one.
    const part = asksCount && countValue < stack ? countValue : undefined;
    if (await give.give(item(part), to, part ? `${part} × ${what}` : what)) setOpen(false);
  }

  const subtitle = (c: GiveRecipient): string =>
    [c.race && tRace(c.race, locale), c.class && tClass(c.class, locale)].filter(Boolean).join(" · ");

  return (
    <>
      <button type="button" onClick={start} disabled={give.pending} aria-label={t("give.buttonFor", { what })}
        className="inline-flex min-h-6 items-center gap-1 rounded border border-border/60 px-2 py-0.5 text-xs text-text-muted hover:border-accent-gold/50 hover:text-accent-gold disabled:opacity-50">
        <Gift size={11} aria-hidden="true" />
        {t("give.button")}
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={close}>
          <div ref={dialog} role="dialog" aria-modal="true" aria-label={t("give.title", { what })} onClick={(e) => e.stopPropagation()}
            className="w-full rounded-t-2xl border-t border-border bg-bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:max-w-sm sm:rounded-xl sm:border">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="font-display text-lg font-semibold text-text-base">{t("give.title", { what })}</h3>
              <button type="button" onClick={close} aria-label={t("common.close")} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text-muted">
                <X size={18} />
              </button>
            </div>
            {to ? (
              <div className="space-y-3">
                <p className="text-sm text-text-muted">{t("give.confirm", { what, name: to.name })}</p>
                {asksCount && (
                  <div className="space-y-1">
                    <label className="flex items-center justify-between gap-3 text-sm text-text-muted">
                      {t("give.count", { max: stack })}
                      <input type="number" inputMode="numeric" min={1} max={stack} step={1} value={count} onChange={(e) => setCount(e.target.value)}
                        aria-invalid={!countValid} aria-describedby={countValid ? undefined : "give-count-error"}
                        className="w-20 rounded border border-border bg-bg-base px-2 py-1 text-right text-text-base focus:border-accent-gold/50 focus:outline-none aria-[invalid=true]:border-accent-red" />
                    </label>
                    {!countValid && <p id="give-count-error" className="text-xs text-accent-red">{t("give.countInvalid", { max: stack })}</p>}
                  </div>
                )}
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setTo(null)} className="min-h-9 rounded-lg border border-border px-3 text-sm text-text-muted hover:text-text-base">
                    {t("common.back")}
                  </button>
                  <button type="button" onClick={() => void confirm()} disabled={give.pending || !countValid} data-autofocus
                    className="min-h-9 rounded-lg bg-accent-gold/15 px-3 text-sm font-medium text-accent-gold hover:bg-accent-gold/25 disabled:opacity-50">
                    {t("give.confirmButton")}
                  </button>
                </div>
              </div>
            ) : (
              <ul className="flex flex-col">
                {give.recipients.map((c, i) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => setTo(c)} data-autofocus={i === 0 ? true : undefined}
                      className="flex min-h-12 w-full flex-col justify-center rounded-lg px-3 text-left hover:bg-bg-elevated">
                      <span className="text-sm font-medium text-text-base">{c.name}</span>
                      {subtitle(c) && <span className="text-xs text-text-faint">{subtitle(c)}</span>}
                    </button>
                  </li>
                ))}
                {give.recipients.length === 0 && <li className="px-3 py-3 text-sm text-text-faint">{t("give.noTargets")}</li>}
              </ul>
            )}
          </div>
        </div>
      )}
    </>
  );
}
