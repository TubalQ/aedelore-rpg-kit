"use client";

import { useT, type TranslationKey } from "@/lib/i18n";
import type { SessionState } from "@/lib/schemas/session";
import { cn } from "@/lib/utils/cn";

const LABEL: Record<SessionState, TranslationKey> = {
  planned: "session.statePlanned",
  started: "session.stateStarted",
  locked: "common.locked",
};

const STYLE: Record<SessionState, string> = {
  planned: "bg-bg-elevated text-text-muted",
  started: "bg-accent-green/15 text-accent-green",
  locked: "bg-accent-gold/20 text-accent-gold",
};

/** Planned, Started or Locked: where the session is, and with it whether the players see it. */
export function SessionStateBadge({ state }: { state: SessionState }) {
  const { t } = useT();
  return <span className={cn("rounded px-2 py-0.5 text-xs", STYLE[state])}>{t(LABEL[state])}</span>;
}
