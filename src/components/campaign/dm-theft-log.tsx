"use client";

import { LOCALE_INFO } from "@/lib/i18n/locales";
import { useClearTheftLog, useTheftLog } from "@/hooks/useSteal";
import { THEFT_LOG_KEEP } from "@/lib/domain/steal";
import type { TheftLogEntry } from "@/lib/db/queries/steal";
import { getRules } from "@/lib/domain/rules";
import { loadErrorMessage } from "@/lib/api/error-message";
import { useT } from "@/lib/i18n";
import { ClearLogButton } from "./clear-log-button";

/** The DM's log of every steal roll in the campaign, newest first: who, from whom, what, the roll and the DC; the DM clears it. */
export function DmTheftLog({ campaignId }: { campaignId: number }) {
  const { t, locale } = useT();
  const hasSteal = !!getRules().steal;
  const { data, error, isLoading } = useTheftLog(campaignId, hasSteal);
  const clear = useClearTheftLog(campaignId);
  if (!hasSteal) return null;
  const when = new Intl.DateTimeFormat(LOCALE_INFO[locale].tag, { dateStyle: "short", timeStyle: "short" });

  return (
    <section className="rounded-lg border border-border bg-bg-surface p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-text-base">{t("campaign.theftLog")}</h2>
        {!!data?.thefts.length && <ClearLogButton confirmKey="campaign.clearTheftLogConfirm" pending={clear.isPending} clear={() => clear.mutateAsync()} />}
      </div>
      <p className="text-xs text-text-muted">{t("campaign.theftLogHint", { keep: THEFT_LOG_KEEP })}</p>
      {isLoading ? (
        <p className="text-sm text-text-muted">{t("steal.loading")}</p>
      ) : error && !data ? (
        <p className="text-sm text-accent-red">{loadErrorMessage(error, "campaign.loadCharactersError", "campaign.notFound")}</p>
      ) : !data || data.thefts.length === 0 ? (
        <p className="text-sm text-text-faint">{t("campaign.theftLogEmpty")}</p>
      ) : (
        <ul className="divide-y divide-border">
          {data.thefts.map((e) => (
            <li key={e.id} className="py-2 text-sm">
              <p className="text-text-base">
                {e.step === "open" ? t("campaign.theftOpen", { thief: e.thief, target: e.target }) : t("campaign.theftTake", { thief: e.thief, target: e.target, item: e.itemName ?? "" })}
                {": "}
                <span className={e.success ? "text-accent-green" : "text-accent-red"}>{outcome(e, t)}</span>
              </p>
              <p className="font-mono text-xs text-text-muted">
                {when.format(new Date(e.at))} · {t("campaign.theftRoll", { natural: e.natural, skill: e.skill, bonus: e.bonus, total: e.total, dc: e.dc })}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function outcome(e: TheftLogEntry, t: ReturnType<typeof useT>["t"]): string {
  if (!e.success) return t("campaign.theftFail");
  return e.carried ? t("campaign.theftSuccess") : t("campaign.theftNotCarried");
}
