"use client";

import type { CharacterData } from "@/lib/schemas/character";
import { RELATION_TYPES, relationColor } from "@/lib/character/relationships";
import { useT } from "@/lib/i18n";

interface RelationshipRowProps {
  rel: CharacterData["relationships"][number];
  onRelation: (relation: string) => void;
  onNotes: (notes: string) => void;
  onArchive: () => void;
  onRemove: () => void;
}

/** One active relationship: name, kind, archive and remove, and the notes. */
export function RelationshipRow({ rel, onRelation, onNotes, onArchive, onRemove }: RelationshipRowProps) {
  const { t } = useT();
  return (
    <div className="rounded border border-border/50 bg-bg-base px-3 py-2 space-y-1">
      <div className="flex items-center gap-2">
        <span className="text-sm font-medium text-text-base flex-1">{rel.name}</span>
        <select
          value={rel.relation}
          onChange={(e) => onRelation(e.target.value)}
          className={`rounded border border-border bg-bg-surface px-1.5 py-0.5 text-xs ${relationColor(rel.relation)} focus:outline-none`}
        >
          {RELATION_TYPES.map((rt) => (
            <option key={rt} value={rt}>{t(`relation.${rt}`)}</option>
          ))}
        </select>
        <button
          onClick={onArchive}
          className="text-xs text-text-faint hover:text-text-muted"
        >
          {t("common.archive")}
        </button>
        <button
          onClick={onRemove}
          aria-label={`${t("common.remove")} ${rel.name}`}
          className="text-xs text-accent-red hover:text-accent-red"
        >
          X
        </button>
      </div>
      <input
        type="text"
        value={rel.notes}
        onChange={(e) => onNotes(e.target.value)}
        className="w-full bg-transparent text-xs text-text-faint outline-none"
        placeholder={t("relationships.notesPlaceholder")} aria-label={t("relationships.notesPlaceholder")}
      />
    </div>
  );
}
