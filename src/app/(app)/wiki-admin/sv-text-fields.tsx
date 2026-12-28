"use client";

import { useId } from "react";
import { useT } from "@/lib/i18n";

const INPUT = "w-full bg-bg-base border border-border rounded-lg px-3 py-2 text-text-base focus:border-accent-gold focus:outline-none focus:ring-1 focus:ring-accent-gold";

interface Props {
  titleSv: string;
  descriptionSv: string;
  onTitleSv: (value: string) => void;
  onDescriptionSv: (value: string) => void;
  /** A Swedish description without a Swedish title: it cannot be saved. */
  incomplete: boolean;
}

/**
 * A book's or chapter's Swedish version: its title and description. Without a
 * Swedish title a reader in Swedish sees the English ones.
 */
export function SvTextFields({ titleSv, descriptionSv, onTitleSv, onDescriptionSv, incomplete }: Props) {
  const { t } = useT();
  const fid = useId();

  return (
    <fieldset className="space-y-3 rounded-lg border border-border p-4">
      <legend className="px-1 text-sm font-semibold text-text-base">{t("wikiAdmin.svVersion")}</legend>
      <p id={`${fid}-hint`} className="text-xs text-text-muted">{t("wikiAdmin.svDescriptionHint")}</p>
      <div>
        <label htmlFor={`${fid}-title`} className="block text-sm text-text-muted mb-1">{t("wikiAdmin.titleSv")}</label>
        <input
          id={`${fid}-title`}
          lang="sv"
          value={titleSv}
          onChange={(e) => onTitleSv(e.target.value)}
          aria-describedby={`${fid}-hint${incomplete ? ` ${fid}-error` : ""}`}
          aria-invalid={incomplete}
          className={INPUT}
        />
        {incomplete && <p id={`${fid}-error`} className="mt-1 text-xs text-accent-red">{t("wikiAdmin.svTitleRequired")}</p>}
      </div>
      <div>
        <label htmlFor={`${fid}-description`} className="block text-sm text-text-muted mb-1">{t("wikiAdmin.descriptionSv")}</label>
        <textarea
          id={`${fid}-description`}
          lang="sv"
          value={descriptionSv}
          onChange={(e) => onDescriptionSv(e.target.value)}
          rows={3}
          className={`${INPUT} resize-none`}
        />
      </div>
    </fieldset>
  );
}

/** The chip in an admin list next to a chapter or page that has a Swedish version. */
export function SvBadge() {
  const { t } = useT();
  return (
    <span title={t("wikiAdmin.svBadgeTitle")} className="ml-2 rounded border border-accent-gold/40 px-1 text-[10px] font-semibold text-accent-gold">
      {t("wikiAdmin.svBadge")}
    </span>
  );
}
