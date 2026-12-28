"use client";

import type { CharacterData } from "@/lib/schemas/character";
import { POTION_COUNT_MAX } from "@/lib/schemas/character";
import { drinkRefusal, potionEffect, potionForClass, potionLabel, potionUseRefusal, sheetPotions, type PotionUseRefusal } from "@/lib/domain/potions";
import { getTransformsForClass } from "@/lib/domain/transforms";
import type { SheetUsePotion } from "@/hooks/useUsePotion";
import { useT, type TranslationKey } from "@/lib/i18n";

interface TopBandPotionsProps {
  data: CharacterData;
  /** Saves at once: every change is a button. */
  onChange: (partial: Partial<CharacterData>) => void;
  /** The Use buttons: the server takes one and works out what it gives. */
  use: SheetUsePotion;
  /** In a campaign only its DM sets the counts: the others see no + and −. */
  countsReadOnly: boolean;
}

const STEP =
  "inline-flex h-7 w-7 shrink-0 items-center justify-center border border-border text-sm leading-none text-text-muted hover:border-[color:var(--cs-gold-rule)] hover:text-[color:var(--cs-gold-bright)] disabled:opacity-40 pointer-coarse:h-9 pointer-coarse:w-9";

const USE =
  "inline-flex min-h-7 shrink-0 items-center justify-center border border-border px-2 text-[11px] uppercase tracking-[0.12em] text-text-muted hover:border-[color:var(--cs-gold-rule)] hover:text-[color:var(--cs-gold-bright)] disabled:opacity-40 disabled:hover:border-border disabled:hover:text-text-muted pointer-coarse:min-h-9";

const REFUSAL_TEXT: Record<PotionUseRefusal, TranslationKey> = {
  noneLeft: "apiError.potionNoneLeft",
  down: "apiError.potionDown",
  transformed: "apiError.potionTransformed",
};

/**
 * The band's potions, under the coins and food and above the sheet's tabs,
 * so they show on every tab: one cell per potion the character's class has,
 * and any other it holds some of, with a count and its effect. What there is
 * and how many a character carries at most is game data (the potions kind).
 * Use drinks one on the server, which works out what it gives; it is grey with
 * none left, at 0 HP or in a form of the class, and says why. The + and − are
 * for the owner outside a campaign and for the DM: the + stops at the cap, and
 * for a potion the class does not have (held from before, or the game
 * narrowed its classes) the count can only fall, since the server refuses the
 * raise (potionViolation).
 */
export function TopBandPotions({ data, onChange, use, countsReadOnly }: TopBandPotionsProps) {
  const { t, locale } = useT();
  const list = sheetPotions(data.class, data.potions);
  if (list.length === 0) return null;
  const transforms = data.class ? getTransformsForClass(data.class) : undefined;
  const noDrinking = drinkRefusal(data, transforms);

  function setCount(id: string, n: number) {
    onChange({ potions: { ...data.potions, [id]: n } });
  }

  return (
    // A div, not a section: the sheet's `.sheet-classic section` rules would take its border and the label's size.
    <div role="group" aria-labelledby="potions-title" className="@container -mt-[18px] border-b border-[color:var(--cs-line-soft)]">
      <div
        id="potions-title"
        className="px-2.5 pt-2 text-[9px] uppercase tracking-[0.2em] text-text-faint"
        style={{ fontFamily: "var(--font-heading)" }}
      >
        {t("potions.title")}
      </div>
      {countsReadOnly && <p className="px-2.5 text-[10px] text-text-faint">{t("potions.dmSets")}</p>}
      {/* The Use buttons are disabled, so their title reaches neither the keyboard nor a touch screen: say why here. */}
      {noDrinking && (
        <p role="status" className="px-2.5 pt-1 text-xs text-accent-red">
          {t(REFUSAL_TEXT[noDrinking], { potion: "", potionSv: "" })}
        </p>
      )}
      <ul className="grid grid-cols-1 @md:grid-cols-2">
        {list.map((p) => {
          const name = potionLabel(p, locale);
          const count = data.potions[p.id] ?? 0;
          const cap = p.max > 0 ? p.max : POTION_COUNT_MAX;
          const atMax = p.max > 0 && count >= p.max;
          const forClass = potionForClass(p, data.class);
          const refusal = potionUseRefusal(data, p, transforms);
          const why = refusal ? t(REFUSAL_TEXT[refusal], { potion: name, potionSv: name }) : undefined;
          return (
            <li key={p.id} className="min-w-0 px-2.5 py-2">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <span className="min-w-0 flex-1 basis-24 truncate text-sm text-text-base">{name}</span>
                <span className="flex items-center gap-1.5">
                  <span className="cs-num min-w-[22px] text-center text-[21px] text-accent-gold" aria-live="polite">
                    {count}
                  </span>
                  {!countsReadOnly && (
                    <>
                      <button
                        type="button"
                        className={STEP}
                        aria-label={`${t("common.decrease")} ${name}`}
                        disabled={count <= 0}
                        onClick={() => setCount(p.id, Math.max(0, count - 1))}
                      >
                        −
                      </button>
                      <button
                        type="button"
                        className={STEP}
                        aria-label={`${t("common.increase")} ${name}`}
                        disabled={count >= cap || !forClass}
                        onClick={() => setCount(p.id, Math.min(cap, count + 1))}
                      >
                        +
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className={USE}
                    style={{ fontFamily: "var(--font-heading)" }}
                    aria-label={why ? `${t("potions.useLabel", { potion: name })}: ${why}` : t("potions.useLabel", { potion: name })}
                    title={why}
                    disabled={refusal !== null || use.pending}
                    onClick={() => void use.use(p.id)}
                  >
                    {t("potions.use")}
                  </button>
                </span>
              </div>
              {p.effect && <p className="mt-0.5 text-[11px] leading-snug text-text-muted">{potionEffect(p, locale)}</p>}
              {!forClass ? (
                <p className="mt-0.5 text-[10px] text-text-faint">{t("potions.notForClass")}</p>
              ) : (
                p.max > 0 && (
                  <p className="mt-0.5 text-[10px] text-text-faint">{atMax ? t("potions.atMax") : t("potions.max", { max: p.max })}</p>
                )
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
