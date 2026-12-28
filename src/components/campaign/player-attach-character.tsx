"use client";

import Link from "next/link";
import { useT } from "@/lib/i18n";
import { errorMessage } from "@/lib/api/error-message";

interface PlayerAttachCharacterProps {
  campaignId: number;
  attachable: { id: number; name: string }[];
  attachId: string;
  onAttachId: (id: string) => void;
  onAttach: () => void;
  pending: boolean;
  error: Error | null;
}

/** Bringing one of the player's own characters when they joined without one. */
export function PlayerAttachCharacter({ campaignId, attachable, attachId, onAttachId, onAttach, pending, error }: PlayerAttachCharacterProps) {
  const { t } = useT();
  return (
    <section className="rounded-lg border border-accent-gold/40 bg-accent-gold/5 p-4 space-y-3">
      <p className="text-sm text-text-base">{t("campaign.selectCharacterPrompt")}</p>
      {attachable.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={attachId}
            onChange={(e) => onAttachId(e.target.value)}
            className="rounded-lg border border-border bg-bg-base px-3 py-2 text-text-base focus:border-accent-gold focus:outline-none"
          >
            <option value="">-</option>
            {attachable.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <button
            onClick={onAttach}
            disabled={!attachId || pending}
            className="rounded-lg bg-accent-purple px-4 py-2 text-sm font-semibold text-on-accent-purple transition-colors hover:bg-accent-purple/80 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {pending ? t("campaign.attaching") : t("campaign.attachCharacter")}
          </button>
        </div>
      ) : (
        <p className="text-sm text-text-faint">
          {t("campaign.noCharacterToBring")}{" "}
          <Link href={`/characters/new?returnTo=/campaigns/${campaignId}`} className="text-accent-gold hover:underline">
            {t("character.create")}
          </Link>
        </p>
      )}
      {error && (
        <p className="text-sm text-accent-red">
          {t("campaign.attachError", { error: errorMessage(error) })}
        </p>
      )}
    </section>
  );
}
