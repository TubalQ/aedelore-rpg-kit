"use client";

import { useT } from "@/lib/i18n";
import { localizeVoidStage, type VoidStageData } from "@/lib/domain/void-corruption";

// The stages of Void corruption as a wiki table, read from the game data (the
// voidCorruption kind) and shown in the reader's language: a rules page holds
// a placeholder instead of a copy of the stages (lib/wiki/game-tables.ts).
export function VoidStages({ stages }: { stages: readonly VoidStageData[] }) {
  const { t, locale } = useT();
  if (stages.length === 0) return <p lang={locale} className="text-text-muted italic">{t("void.noStages")}</p>;

  return (
    <div lang={locale} className="my-6 overflow-x-auto" data-game-table-filled="void-stages">
      <table className="w-full text-sm">
        <caption className="mb-2 text-left font-display text-lg text-accent-gold">{t("void.stages")}</caption>
        <thead>
          <tr className="border-b border-border text-left text-text-muted">
            <th scope="col" className="py-2 pr-3">{t("void.stepColumn")}</th>
            <th scope="col" className="py-2 pr-3">{t("void.stage")}</th>
            <th scope="col" className="py-2 pr-3">{t("void.boon")}</th>
            <th scope="col" className="py-2 pr-3">{t("void.ability")}</th>
            <th scope="col" className="py-2">{t("void.price")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border align-top">
          {stages.map((data, i) => {
            const stage = localizeVoidStage(data, locale);
            return (
              <tr key={data.name}>
                <td className="py-2 pr-3 text-text-base">{i + 1}</td>
                <th scope="row" className="py-2 pr-3 text-left font-semibold text-text-base">
                  {stage.name}
                  <span className="mt-1 block font-normal text-text-muted">{stage.description}</span>
                </th>
                <td className="py-2 pr-3 text-text-base">{stage.boon}</td>
                <td className="py-2 pr-3 text-text-base">
                  <span className="font-semibold">{stage.abilityName}</span>
                  <span className="block">{stage.ability}</span>
                </td>
                <td className="py-2 text-text-base">{stage.price}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
