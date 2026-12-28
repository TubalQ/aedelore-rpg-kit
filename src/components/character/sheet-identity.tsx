"use client";

import Link from "next/link";
import type { CharacterResponse } from "@/lib/schemas/character";
import { useT } from "@/lib/i18n";
import { SheetName } from "./sheet-name";

/** The sheet's head: number and name, and for the campaign's DM the DM-mode banner. */
export function SheetIdentity({ character, viewerIsDm }: { character: CharacterResponse; viewerIsDm: boolean }) {
  const { t } = useT();
  return (
    <>
      <div className="grid gap-1.5 text-center">
        <div className="cs-eyebrow">{t("character.sheetEyebrow", { id: character.id })}</div>
        <SheetName character={character} viewerIsDm={viewerIsDm} />
      </div>
      <div className="cs-rule opacity-50 mt-3 mb-[3px]"></div>
      <div className="cs-rule opacity-30"></div>

      {viewerIsDm && (
        <div className="mt-3.5 flex items-center justify-between gap-3 border border-accent-gold/40 bg-accent-gold/10 px-3 py-2 text-sm">
          <span className="text-accent-gold">{t("character.dmModeBanner", { name: character.name })}</span>
          {character.campaignId != null && (
            <Link href={`/campaigns/${character.campaignId}`} className="shrink-0 text-xs text-text-muted underline hover:text-text-base">
              {t("character.backToCampaign")}
            </Link>
          )}
        </div>
      )}
    </>
  );
}
