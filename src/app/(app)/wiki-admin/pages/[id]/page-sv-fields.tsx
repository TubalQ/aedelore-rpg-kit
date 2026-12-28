"use client";

import { useId, useState } from "react";
import { useT } from "@/lib/i18n";
import type { PageFields } from "./page-fields-form";

const INPUT = "w-full bg-bg-base border border-border rounded-lg px-3 py-2 text-text-base focus:border-accent-gold focus:outline-none focus:ring-1 focus:ring-accent-gold";

type SvField = "titleSv";

interface Props {
  fields: PageFields;
  setSv: (key: SvField, value: string) => void;
  /** Whether the page has a Swedish version saved. */
  saved: boolean;
  /** A Swedish text without a Swedish title: it cannot be saved. */
  incomplete: boolean;
  /** Fills the Swedish fields with the English ones, to translate from. */
  onCopyFromEnglish: () => void;
  /** Removes the saved Swedish version (asked twice here). */
  onDelete: () => void;
}

/**
 * The Swedish version's title, above its text. The address, tags, chapter,
 * order and author note stay on the English tab: both versions share them.
 * Its summary comes from its text, on the server.
 */
export function PageSvFields({ fields, setSv, saved, incomplete, onCopyFromEnglish, onDelete }: Props) {
  const { t } = useT();
  const fid = useId();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const blank = !fields.titleSv.trim() && !fields.contentSv.trim();

  return (
    <div className="space-y-4">
      <p className="text-xs text-text-muted">{t("wikiAdmin.svShared")}</p>
      {!saved && <p className="text-sm text-text-muted">{t("wikiAdmin.noSvVersion")}</p>}
      <div className="flex flex-wrap gap-3">
        {blank && (
          <button type="button" onClick={onCopyFromEnglish} className="rounded-lg border border-border px-3 py-1.5 text-sm text-text-base hover:border-accent-gold hover:text-accent-gold">
            {t("wikiAdmin.copyFromEnglish")}
          </button>
        )}
        {saved && (
          <button
            type="button"
            onClick={() => { if (!confirmDelete) { setConfirmDelete(true); return; } setConfirmDelete(false); onDelete(); }}
            className="rounded-lg px-3 py-1.5 text-sm text-accent-red hover:bg-accent-red/10"
          >
            {confirmDelete ? t("wikiAdmin.confirmDeleteSv") : t("wikiAdmin.deleteSv")}
          </button>
        )}
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <label htmlFor={`${fid}-title`} className="block text-sm text-text-muted mb-1">{t("wikiAdmin.titleSv")}</label>
          <input
            id={`${fid}-title`}
            lang="sv"
            value={fields.titleSv}
            onChange={(e) => setSv("titleSv", e.target.value)}
            aria-invalid={incomplete}
            aria-describedby={incomplete ? `${fid}-error` : undefined}
            className={INPUT}
          />
          {incomplete && <p id={`${fid}-error`} className="mt-1 text-xs text-accent-red">{t("wikiAdmin.svTitleRequired")}</p>}
        </div>
      </div>
    </div>
  );
}
