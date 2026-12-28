"use client";

import type { CharacterData } from "@/lib/schemas/character";
import { useT } from "@/lib/i18n";
import { RaceClassSection } from "./sections/race-class";
import { RelationshipsSection } from "./sections/relationships";

interface LoreTabProps {
  data: CharacterData;
  raceClassLocked: boolean;
  keepWorthiness: boolean;
  onChange: (partial: Partial<CharacterData>) => void;
  onImmediate: (partial: Partial<CharacterData>) => void;
}

/** Sheet II: race and class, relationships and background. */
export function LoreTab({ data, raceClassLocked, keepWorthiness, onChange, onImmediate }: LoreTabProps) {
  const { t } = useT();
  return (
    <div className="pt-6 flex flex-col gap-7 min-w-0">
      <RaceClassSection data={data} locked={raceClassLocked} keepWorthiness={keepWorthiness} onChange={onImmediate} />
      <RelationshipsSection data={data} onChange={onChange} />
      <section className="cs-section space-y-3">
        <div className="cs-rulehead">
          <div className="hr"></div>
          <div className="lbl">{t("overview.background")}</div>
          <div className="hr"></div>
        </div>
        <textarea
          value={data.background}
          onChange={(e) => onChange({ background: e.target.value })}
          rows={5}
          className="w-full border border-[color:var(--cs-line-soft)] bg-bg-elevated px-3.5 py-3 text-sm text-text-base leading-[1.85] resize-y focus:border-accent-gold/50 focus:outline-none"
          style={{ fontFamily: "var(--font-serif)" }}
          placeholder={t("overview.backgroundPlaceholder")} aria-label={t("overview.backgroundPlaceholder")}
        />
      </section>
    </div>
  );
}
