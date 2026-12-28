"use client";

import { useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { useStealAction, useStealView } from "@/hooks/useSteal";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { useSheetAction } from "@/hooks/useSheetAction";
import { useStealCloseOnLeave } from "@/hooks/useStealCloseOnLeave";
import { useStealBagExpiry } from "@/hooks/useStealBagExpiry";
import type { StealResult } from "@/lib/db/queries/steal";
import type { StealItem } from "@/lib/schemas/character";
import { bagMinutesLeft, STEAL_DIE, type StealRoll } from "@/lib/domain/steal";
import { loadErrorMessage } from "@/lib/api/error-message";
import { useT } from "@/lib/i18n";

interface StealDialogProps {
  characterId: number;
  /** Saves the sheet's pending edits first: a theft writes the thief's pack. */
  flush: () => Promise<boolean>;
  onClose: () => void;
}

/**
 * The steal dialog: pick a companion and roll to open their bag; with
 * the bag open, its names only, and a roll to take one. Closing the dialog
 * with the bag open ends the try (useStealCloseOnLeave), and so does the
 * bag's time running out (useStealBagExpiry). The server rolls;
 * the dialog shows the roll and the outcome, never the DC.
 */
export function StealDialog({ characterId, flush, onClose }: StealDialogProps) {
  const { t } = useT();
  const dialog = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const { data: view, isLoading, error, dataUpdatedAt } = useStealView(characterId, true);
  const action = useStealAction(characterId);
  const [target, setTarget] = useState<number | null>(null);
  const [last, setLast] = useState<StealResult | null>(null);
  const { pending: busy, act } = useSheetAction({ flush, run: action.mutateAsync, flushFailedKey: "steal.flushFailed" });

  const bag = view?.bag ?? null;
  const left = bag ? bagMinutesLeft(bag.msLeft, bag.minutes) : null;
  const spent = view?.state?.done === true;
  // Every way out of the dialog with a bag open ends the try.
  const { close, track } = useStealCloseOnLeave(characterId, view ? bag !== null && !spent : null, onClose);
  useStealBagExpiry(characterId, view, dataUpdatedAt);
  useDialogFocus(dialog, true, close);
  // The backdrop closes only on a press that both started and ended on it:
  // a drag from the panel out onto it (selecting a name) must not spend the try.
  const pressOnBackdrop = useRef(false);

  async function roll(body: { action: "open"; targetId: number } | { action: "take"; item: StealItem }): Promise<void> {
    const out = await track(act(body));
    if (out.ok && "roll" in out.result) setLast(out.result);
  }

  const companions = view?.companions ?? [];
  const picked = target ?? companions[0]?.id ?? null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center"
      onPointerDown={(e) => {
        pressOnBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        const onBackdrop = pressOnBackdrop.current && e.target === e.currentTarget;
        pressOnBackdrop.current = false;
        if (onBackdrop) close();
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[85vh] w-full overflow-y-auto rounded-t-2xl border-t border-border bg-bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:max-w-md sm:rounded-xl sm:border"
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id={titleId} className="font-display text-lg font-semibold text-text-base">
            {t("steal.title")}
          </h3>
          <button type="button" onClick={close} aria-label={t("common.close")} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text-muted">
            <X size={18} />
          </button>
        </div>

        {last && <RollOutcome result={last} />}

        {!view ? (
          isLoading || !error ? (
            <p className="text-sm text-text-muted">{t("steal.loading")}</p>
          ) : (
            <p role="alert" className="text-sm text-accent-red">{loadErrorMessage(error, "steal.loadError", "steal.loadError")}</p>
          )
        ) : bag && !spent ? (
          <div className="space-y-2">
            <p className="text-sm font-medium text-text-base">{t("steal.bagOf", { name: bag.targetName })}</p>
            <p className="text-xs text-text-muted">{t("steal.bagHint")}</p>
            <p className="text-xs text-text-muted">{t(bag.minutes === 1 ? "steal.bagTimeOne" : "steal.bagTime", { minutes: bag.minutes })}</p>
            {left !== null && <p className="text-xs text-text-muted">{t(left === 1 ? "steal.bagTimeLeftOne" : "steal.bagTimeLeft", { minutes: left })}</p>}
            {bag.items.length === 0 ? (
              <p className="text-sm text-text-muted">{t("steal.emptyBag")}</p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {bag.items.map((item) => (
                  <li key={item.key} className="flex items-center justify-between gap-2 px-3 py-2">
                    <span className="min-w-0 break-words text-sm text-text-base">{item.name}</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void roll({ action: "take", item: item.take })}
                      className="min-h-9 shrink-0 rounded-lg bg-accent-gold/15 px-3 text-sm font-medium text-accent-gold hover:bg-accent-gold/25 disabled:opacity-50"
                    >
                      {t("steal.take")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : spent ? (
          <p className="text-sm text-text-muted">{t("steal.spent")}</p>
        ) : companions.length === 0 ? (
          <p className="text-sm text-text-muted">{t("steal.noCompanions")}</p>
        ) : (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-text-base">{t("steal.pickCompanion")}</legend>
            <p className="text-xs text-text-muted">{t("steal.openHint")}</p>
            <div className="space-y-1">
              {companions.map((c) => (
                <label key={c.id} className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-border px-3 text-sm text-text-base has-[:checked]:border-accent-gold/60">
                  <input type="radio" name={`${titleId}-target`} checked={picked === c.id} onChange={() => setTarget(c.id)} />
                  {c.name}
                </label>
              ))}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy || picked === null || !view.canTry}
                onClick={() => picked !== null && void roll({ action: "open", targetId: picked })}
                data-autofocus
                className="min-h-9 rounded-lg bg-accent-gold/15 px-3 text-sm font-medium text-accent-gold hover:bg-accent-gold/25 disabled:opacity-50"
              >
                {t("steal.open")}
              </button>
            </div>
          </fieldset>
        )}
      </div>
    </div>
  );
}

function RollOutcome({ result }: { result: StealResult }) {
  const { t } = useT();
  const { roll } = result;
  const text =
    result.step === "open"
      ? roll.success
        ? t("steal.openSuccess")
        : t("steal.openFail")
      : roll.success
        ? result.carried === false
          ? t("steal.takeNotCarried", { item: result.itemName ?? "" })
          : t("steal.takeSuccess", { item: result.itemName ?? "" })
        : t("steal.takeFail");
  return (
    <div role="status" className={`mb-3 rounded-lg border px-3 py-2 text-sm ${roll.success ? "border-accent-green/40 text-accent-green" : "border-accent-red/40 text-accent-red"}`}>
      <p className="font-mono text-xs text-text-muted">{rollLine(roll, t)}</p>
      {natural(roll, t)}
      <p>{text}</p>
    </div>
  );
}

type T = ReturnType<typeof useT>["t"];

function rollLine(roll: StealRoll, t: T): string {
  const values = { natural: roll.natural, skill: roll.skill, bonus: roll.bonus, total: roll.total };
  return roll.bonus > 0 ? t("steal.rollLineBonus", values) : t("steal.rollLine", values);
}

function natural(roll: StealRoll, t: T) {
  if (roll.natural === STEAL_DIE) return <p className="text-xs">{t("steal.natural20")}</p>;
  if (roll.natural === 1) return <p className="text-xs">{t("steal.natural1")}</p>;
  return null;
}
