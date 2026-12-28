"use client";

import { useId, useRef, useState } from "react";
import { Moon, X } from "lucide-react";
import type { CharacterData } from "@/lib/schemas/character";
import { computeRest, REST_KINDS, type RestKind, type RestRefusal } from "@/lib/domain/rest";
import { getRules } from "@/lib/domain/rules";
import { bagOpenMinutes } from "@/lib/domain/steal";
import { useStealClock } from "@/hooks/useStealClock";
import { getTransformsForClass } from "@/lib/domain/transforms";
import { REST_LABELS, restChangeLine, restResetsStealTry } from "@/lib/character/rest-text";
import type { SheetRest } from "@/hooks/useRest";
import { focusableIn, useDialogFocus } from "@/hooks/useDialogFocus";
import { useT, type TranslationKey } from "@/lib/i18n";
import { gameText } from "@/lib/i18n/game-terms";

const REFUSAL_TEXT: Record<RestRefusal, TranslationKey> = {
  bleeding: "apiError.restBleeding",
  transformed: "apiError.restTransformed",
  down: "apiError.restDown",
};

interface TopBandRestProps {
  data: CharacterData;
  rest: SheetRest;
  /** In a campaign whose DM releases the long rest, and has not yet for this character: Long rest is grey. */
  longWaits?: boolean;
}

/**
 * The band's Short rest and Long rest buttons. A click asks first and
 * shows what the rest gives (the HP roll still to come) or why the character
 * cannot rest; the server does the rest and rolls. A game without rests
 * (no `rest` in its rules) has no buttons. Where the DM releases the long
 * rest and has not, Long rest is grey and says it waits for the DM.
 */
export function TopBandRest({ data, rest, longWaits = false }: TopBandRestProps) {
  const { t, locale } = useT();
  const rules = getRules();
  const [open, setOpen] = useState<RestKind | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const close = (): void => setOpen(null);
  useDialogFocus(dialog, open !== null, close);
  const stealMinutes = bagOpenMinutes(rules.steal);
  const stealNow = useStealClock(data.stealing, stealMinutes);

  if (!rules.rest || data.maxHp <= 0) return null;
  const outcome = open ? computeRest(data, open, rules, data.class ? getTransformsForClass(data.class) : undefined) : null;
  const def = open ? rules.rest[open] : null;
  const stealReset = open ? restResetsStealTry(data, open, stealMinutes, stealNow) : false;
  const note = def ? gameText("rules", locale)(def.note ?? "", def.noteSv) : undefined;

  async function confirm(kind: RestKind) {
    if (await rest.rest(kind)) {
      setOpen(null);
      return;
    }
    // Refused or failed: the dialog stays, and focus, which left the button
    // while it was disabled, goes back into it.
    const root = dialog.current;
    if (root) (root.querySelector<HTMLElement>("[data-autofocus]") ?? focusableIn(root)[0])?.focus();
  }

  return (
    <>
      <div role="group" aria-label={t("rest.buttons")} className="grid grid-cols-2 gap-2">
        {REST_KINDS.map((kind) => {
          const waits = kind === "long" && longWaits;
          return (
            <button
              key={kind}
              type="button"
              onClick={() => setOpen(kind)}
              disabled={rest.pending || waits}
              title={waits ? t("rest.waitsForDmHint") : undefined}
              className="inline-flex min-h-8 flex-col items-center justify-center border border-border px-2 py-1 text-xs uppercase tracking-[0.15em] text-text-muted hover:border-[color:var(--cs-gold-rule)] hover:text-[color:var(--cs-gold-bright)] disabled:opacity-50 disabled:hover:border-border disabled:hover:text-text-muted pointer-coarse:min-h-11"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              <span className="inline-flex items-center gap-1.5">
                <Moon size={12} aria-hidden="true" />
                {t(REST_LABELS[kind])}
              </span>
              {waits && <span className="text-[10px] normal-case tracking-normal">{t("rest.waitsForDm")}</span>}
            </button>
          );
        })}
      </div>
      {open && outcome && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={close}>
          <div
            ref={dialog}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            onClick={(e) => e.stopPropagation()}
            className="w-full rounded-t-2xl border-t border-border bg-bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:max-w-sm sm:rounded-xl sm:border"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 id={titleId} className="font-display text-lg font-semibold text-text-base">
                {t("rest.confirmTitle", { rest: t(REST_LABELS[open]) })}
              </h3>
              <button type="button" onClick={close} aria-label={t("common.close")} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text-muted">
                <X size={18} />
              </button>
            </div>
            {note && <p className="mb-2 text-xs text-text-muted">{note}</p>}
            {outcome.ok ? (
              outcome.changes.length > 0 || stealReset ? (
                <div className="space-y-1">
                  <p className="text-sm text-text-muted">{t("rest.gives")}</p>
                  <ul className="list-disc space-y-0.5 pl-5 text-sm text-text-base">
                    {outcome.changes.map((c) => (
                      <li key={c.field}>{restChangeLine(c, t)}</li>
                    ))}
                    {stealReset && <li>{t("rest.stealReset")}</li>}
                  </ul>
                </div>
              ) : (
                <p className="text-sm text-text-muted">{t("rest.nothingToGive")}</p>
              )
            ) : (
              <p role="alert" className="text-sm text-accent-red">{t(REFUSAL_TEXT[outcome.refusal])}</p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={close} className="min-h-9 rounded-lg border border-border px-3 text-sm text-text-muted hover:text-text-base">
                {t("common.cancel")}
              </button>
              {outcome.ok && (
                <button
                  type="button"
                  onClick={() => void confirm(open)}
                  disabled={rest.pending}
                  data-autofocus
                  className="min-h-9 rounded-lg bg-accent-gold/15 px-3 text-sm font-medium text-accent-gold hover:bg-accent-gold/25 disabled:opacity-50"
                >
                  {t("rest.confirm")}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
