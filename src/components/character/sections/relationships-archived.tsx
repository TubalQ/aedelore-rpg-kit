"use client";

import { Archive } from "lucide-react";
import type { CharacterData } from "@/lib/schemas/character";
import { isRelationType } from "@/lib/character/relationships";
import { useT } from "@/lib/i18n";

interface RelationshipsArchivedProps {
  archived: CharacterData["relationships"];
  /** Restores the `index`th archived relationship. */
  onRestore: (index: number) => void;
  /** Kept by the section, so the list stays open when the last one is restored and another archived. */
  showArchived: boolean;
  onToggle: () => void;
}

/** The archived relationships behind a show/hide button, each with restore. */
export function RelationshipsArchived({ archived, onRestore, showArchived, onToggle }: RelationshipsArchivedProps) {
  const { t } = useT();
  return (
    <div>
      <button
        onClick={onToggle}
        className="inline-flex items-center gap-1 rounded border border-border/50 bg-bg-base px-2 py-1 text-xs text-text-muted hover:text-text-base hover:border-border transition-colors"
      >
        <Archive size={11} />
        {showArchived ? t("common.hide") : t("common.show")} {t("common.archive").toLowerCase()} ({archived.length})
      </button>
      {showArchived && (
        <div className="mt-2 space-y-1">
          {archived.map((rel, archIdx) => (
            <div key={archIdx} className="flex items-center gap-2 rounded border border-border/30 bg-bg-base/50 px-3 py-1.5 opacity-60">
              <span className="flex-1 text-xs text-text-faint">{rel.name}</span>
              <span className="text-[10px] text-text-faint">{isRelationType(rel.relation) ? t(`relation.${rel.relation}`) : rel.relation}</span>
              <button
                onClick={() => onRestore(archIdx)}
                className="text-xs text-accent-green hover:text-accent-green"
              >
                {t("common.restore")}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
