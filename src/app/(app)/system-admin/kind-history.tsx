"use client";

import { LOCALE_INFO } from "@/lib/i18n/locales";
import { useState } from "react";
import { useT } from "@/lib/i18n";
import { errorMessage } from "@/lib/api/error-message";
import { useKindHistory } from "@/hooks/useKindHistory";
import type { KindVersion } from "@/lib/db/queries/system-data";
import { ghost } from "./admin-styles";

/**
 * A kind's earlier versions, behind a button so that the list is
 * only fetched when the admin opens it: when each was saved, by whom, and
 * how large it is, newest first, each with a restore. A restore is a save of
 * the old value and goes through the same checks.
 */
export function KindHistory({
  kind,
  dirty,
  busy,
  onRestore,
}: {
  kind: string;
  /** The editor has unsaved changes, which a restore drops. */
  dirty: boolean;
  /** A save or restore is under way. */
  busy: boolean;
  onRestore: (versionId: number) => void;
}) {
  const { t, locale } = useT();
  const [open, setOpen] = useState(false);
  const { data, isLoading, isError, error } = useKindHistory(kind, open);
  const when = (iso: string): string => new Date(iso).toLocaleString(LOCALE_INFO[locale].tag);
  const who = (name: string | null): string => name ?? t("admin.history.unknown");

  function restore(version: KindVersion): void {
    const question = t("admin.history.confirm", { when: when(version.savedAt) });
    if (!window.confirm(dirty ? `${question} ${t("admin.history.confirmDirty")}` : question)) return;
    onRestore(version.id);
  }

  return (
    <div className="space-y-2">
      <button type="button" className={ghost} aria-expanded={open} onClick={() => setOpen(!open)}>
        {t("admin.history.toggle")}
      </button>
      {open && (
        <div className="space-y-2 rounded-md border border-border bg-bg-surface p-3 text-sm">
          {isLoading && <p className="text-text-muted">{t("common.loading")}</p>}
          {isError && (
            <p role="alert" className="text-accent-red">
              {t("admin.history.failed", { error: errorMessage(error) })}
            </p>
          )}
          {data?.current && (
            // Local time: the server renders in its own time zone (React #418).
            <p className="text-text-muted" suppressHydrationWarning>
              {t("admin.history.current", { when: when(data.current.savedAt), who: who(data.current.savedBy) })}
            </p>
          )}
          {data && data.versions.length === 0 && <p className="text-text-muted">{t("admin.history.empty")}</p>}
          {data && data.versions.length > 0 && (
            <ul aria-label={t("admin.history.list")} className="divide-y divide-border">
              {data.versions.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                  <span className="text-text-base" suppressHydrationWarning>
                    {when(v.savedAt)}
                  </span>
                  <span className="text-text-muted">{who(v.savedBy)}</span>
                  <span className="text-xs text-text-faint">{t("admin.history.size", { size: Math.max(1, Math.round(v.bytes / 1024)) })}</span>
                  <button type="button" className={`${ghost} ml-auto !py-1`} disabled={busy} onClick={() => restore(v)}>
                    {t("admin.history.restore")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
