import type { ReactElement } from "react";
import { useT } from "@/lib/i18n";
import { gameText } from "@/lib/i18n/game-terms";
import { signed } from "@/lib/domain/creatures";

// Effekt-/bonus-etiketter som små chips (delas av rustning och sköld).
// Armor/shield store disadvantage as string | null (not optional), so allow null.
type EffectSource = {
  advantage?: string | null;
  disadvantage?: string | null;
  bonuses?: { value: number; stat: string }[] | null;
  specialEffect?: string | null;
};

export function EffectChips({ item }: { item: EffectSource }): ReactElement | null {
  const { locale } = useT();
  const chips: ReactElement[] = [];
  if (item.disadvantage)
    chips.push(<span key="dis" className="rounded bg-bg-elevated px-1.5 py-0.5 text-[11px] text-accent-red">{gameText("armor", locale)(item.disadvantage)}</span>);
  if (item.advantage)
    chips.push(<span key="adv" className="rounded bg-bg-elevated px-1.5 py-0.5 text-[11px] text-accent-green">{item.advantage}</span>);
  item.bonuses?.forEach((b, j) =>
    chips.push(<span key={`b${j}`} className="rounded bg-bg-elevated px-1.5 py-0.5 text-[11px] text-accent-green">{signed(b.value)} {b.stat}</span>),
  );
  if (item.specialEffect)
    chips.push(<span key="fx" className="rounded bg-bg-elevated px-1.5 py-0.5 text-[11px] text-accent-purple">{item.specialEffect}</span>);
  return chips.length ? <>{chips}</> : null;
}
