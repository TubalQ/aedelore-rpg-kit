"use client";

import { SessionList } from "@/components/session/session-list";
import type { SessionSummary } from "@/lib/schemas/session";
import { useT } from "@/lib/i18n";

interface CampaignSessionsTabProps {
  sessions: SessionSummary[] | undefined;
  sessionCount: number;
  createPending: boolean;
  onCreate: () => void;
  onDelete: (sessionId: number) => void;
}

/** The campaign's sessions tab: the list and New session. */
export function CampaignSessionsTab({ sessions, sessionCount, createPending, onCreate, onDelete }: CampaignSessionsTabProps) {
  const { t } = useT();
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-text-base">
          {t("campaign.tabSessions")} {sessionCount > 0 && `(${sessionCount})`}
        </h2>
        <button
          onClick={onCreate}
          disabled={createPending}
          className="rounded-lg bg-accent-gold px-4 py-2 text-sm font-semibold text-bg-base hover:bg-accent-gold/80 disabled:opacity-50"
        >
          {createPending ? t("campaign.creatingSession") : t("campaign.newSession")}
        </button>
      </div>
      {sessions && sessions.length > 0 ? (
        <SessionList sessions={sessions} onDelete={onDelete} />
      ) : (
        <div className="rounded-lg border border-border/50 bg-bg-surface p-8 text-center">
          <p className="text-text-faint">{t("campaign.createFirstSession")}</p>
        </div>
      )}
    </div>
  );
}
