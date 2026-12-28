"use client";

import { useId } from "react";
import { Eye } from "lucide-react";
import { playersSeeSession, type SessionNotes, type SessionState } from "@/lib/schemas/session";
import { useT } from "@/lib/i18n";
import { AutoTextarea } from "@/components/ui/auto-textarea";

/**
 * Label for a text the players read on the campaign page (hook, prolog,
 * summary, follow-up): they see it once the session has started.
 */
function PlayersSeeLabel({ label, noteId, state }: { label: string; noteId: string; state: SessionState }) {
  const { t } = useT();
  return (
    <div className="mb-1 flex items-center justify-between gap-2">
      <label className="text-xs text-text-faint">{label}</label>
      <span id={noteId} className="inline-flex items-center gap-1 text-[11px] text-text-muted">
        <Eye className="h-3 w-3" aria-hidden="true" />
        {t(playersSeeSession(state) ? "session.playersSeeThis" : "session.playersSeeOnceStarted")}
      </span>
    </div>
  );
}

interface HookPrologSectionProps {
  /** The session's state: the labels say whether the players see these texts yet. */
  state: SessionState;
  hook: string;
  prolog: string;
  disabled: boolean;
  onHookChange: (hook: string) => void;
  onPrologChange: (prolog: string) => void;
}

export function HookPrologSection({ state, hook, prolog, disabled, onHookChange, onPrologChange }: HookPrologSectionProps) {
  const { t } = useT();
  const hookNote = useId();
  const prologNote = useId();
  return (
    <section className="rounded-lg border border-border bg-bg-surface p-4 space-y-3">
      <h2 className="text-lg font-semibold text-text-base">{t("session.hookAndProlog")}</h2>
      <div>
        <PlayersSeeLabel label={t("session.hookLabel")} noteId={hookNote} state={state} />
        <AutoTextarea
          aria-describedby={hookNote}
          value={hook}
          onChange={(e) => onHookChange(e.target.value)}
          disabled={disabled}
          rows={3}
          className="w-full rounded border border-border bg-bg-base px-2 py-1.5 text-sm text-text-base disabled:opacity-50 focus:border-accent-gold focus:outline-none"
          placeholder={t("session.hookPlaceholder")} aria-label={t("session.hookPlaceholder")}
        />
      </div>
      <div>
        <PlayersSeeLabel label={t("session.prologLabel")} noteId={prologNote} state={state} />
        <AutoTextarea
          aria-describedby={prologNote}
          value={prolog}
          onChange={(e) => onPrologChange(e.target.value)}
          disabled={disabled}
          rows={4}
          className="w-full rounded border border-border bg-bg-base px-2 py-1.5 text-sm text-text-base disabled:opacity-50 focus:border-accent-gold focus:outline-none"
          placeholder={t("session.prologPlaceholder")} aria-label={t("session.prologPlaceholder")}
        />
      </div>
    </section>
  );
}

interface AfterSessionSectionProps {
  state: SessionState;
  sessionNotes: SessionNotes;
  disabled: boolean;
  onSessionNotesChange: (notes: SessionNotes) => void;
}

export function AfterSessionSection({ state, sessionNotes, disabled, onSessionNotesChange }: AfterSessionSectionProps) {
  const { t } = useT();
  const summaryNote = useId();
  const followUpNote = useId();

  function updateNote(field: keyof SessionNotes, value: string) {
    onSessionNotesChange({ ...sessionNotes, [field]: value });
  }

  return (
    <section className="rounded-lg border border-border bg-bg-surface p-4 space-y-3">
      <h2 className="text-lg font-semibold text-text-base">{t("session.sessionNotes")}</h2>
      <div>
        <PlayersSeeLabel label={t("session.summaryLabel")} noteId={summaryNote} state={state} />
        <AutoTextarea
          aria-describedby={summaryNote}
          value={sessionNotes.summary}
          onChange={(e) => updateNote("summary", e.target.value)}
          disabled={disabled}
          rows={3}
          className="w-full rounded border border-border bg-bg-base px-2 py-1.5 text-sm text-text-base disabled:opacity-50 focus:border-accent-gold focus:outline-none"
          placeholder={t("session.summaryPlaceholder")} aria-label={t("session.summaryPlaceholder")}
        />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-text-faint mb-1">{t("session.wentWell")}</label>
          <AutoTextarea
            value={sessionNotes.wentWell}
            onChange={(e) => updateNote("wentWell", e.target.value)}
            disabled={disabled}
            rows={3}
            className="w-full rounded border border-border bg-bg-base px-2 py-1.5 text-sm text-text-base disabled:opacity-50 focus:border-accent-gold focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-xs text-text-faint mb-1">{t("session.canImprove")}</label>
          <AutoTextarea
            value={sessionNotes.improve}
            onChange={(e) => updateNote("improve", e.target.value)}
            disabled={disabled}
            rows={3}
            className="w-full rounded border border-border bg-bg-base px-2 py-1.5 text-sm text-text-base disabled:opacity-50 focus:border-accent-gold focus:outline-none"
          />
        </div>
      </div>
      <div>
        <PlayersSeeLabel label={t("session.followUpLabel")} noteId={followUpNote} state={state} />
        <AutoTextarea
          aria-describedby={followUpNote}
          value={sessionNotes.followUp}
          onChange={(e) => updateNote("followUp", e.target.value)}
          disabled={disabled}
          rows={3}
          className="w-full rounded border border-border bg-bg-base px-2 py-1.5 text-sm text-text-base disabled:opacity-50 focus:border-accent-gold focus:outline-none"
          placeholder={t("session.followUpPlaceholder")} aria-label={t("session.followUpPlaceholder")}
        />
      </div>
    </section>
  );
}
