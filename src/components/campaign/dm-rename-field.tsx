"use client";

import { useId } from "react";
import { useRenameDraft } from "@/hooks/useRenameDraft";
import { CHARACTER_NAME_MAX } from "@/lib/character/name";
import { useT } from "@/lib/i18n";

interface DmRenameFieldProps {
  character: { id: number; name: string };
  campaignId: number;
}

/** The DM's name field for a character in the campaign: inside a campaign only the DM renames. */
export function DmRenameField({ character, campaignId }: DmRenameFieldProps) {
  const { t } = useT();
  const rename = useRenameDraft({ ...character, campaignId });
  const ids = useId();
  const inputId = `${ids}-name`;
  const errorId = `${ids}-error`;
  const unchanged = rename.draft.trim() === character.name.trim();

  return (
    <form
      className="space-y-1"
      onSubmit={(e) => {
        e.preventDefault();
        rename.submit();
      }}
    >
      <label htmlFor={inputId} className="block text-[10px] text-text-muted">
        {t("character.characterName")}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={inputId}
          type="text"
          value={rename.draft}
          maxLength={CHARACTER_NAME_MAX}
          onChange={(e) => rename.setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Escape" || unchanged) return;
            e.preventDefault();
            rename.reset();
          }}
          aria-invalid={rename.error ? true : undefined}
          aria-describedby={rename.error ? errorId : undefined}
          readOnly={rename.pending}
          className="min-w-[160px] flex-1 rounded border border-border bg-bg-base px-2 py-1 text-xs text-text-base pointer-coarse:min-h-11"
        />
        <button
          type="submit"
          disabled={rename.pending || unchanged}
          className="rounded bg-accent-gold/20 px-2 py-1 text-xs text-accent-gold hover:bg-accent-gold/30 disabled:opacity-50 pointer-coarse:min-h-11"
        >
          {t("character.renameButton")}
        </button>
      </div>
      {rename.error && (
        <p id={errorId} role="alert" className="text-xs text-accent-red">
          {rename.error}
        </p>
      )}
    </form>
  );
}
