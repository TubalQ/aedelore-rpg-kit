"use client";

import { useState } from "react";
import type { CharacterData } from "@/lib/schemas/character";
import { useT } from "@/lib/i18n";
import { useUndoableRemove } from "@/hooks/useUndoableRemove";
import { addRelationshipPatch, restoreRelationshipPatch, updateRelationshipPatch } from "@/lib/character/relationships";
import { RelationshipRow } from "./relationship-row";
import { RelationshipAddForm } from "./relationship-add-form";
import { RelationshipsArchived } from "./relationships-archived";

interface RelationshipsProps {
  data: CharacterData;
  onChange: (partial: Partial<CharacterData>) => void;
}

export function RelationshipsSection({ data, onChange }: RelationshipsProps) {
  const { t } = useT();
  const [showArchived, setShowArchived] = useState(false);

  const active = data.relationships.filter((r) => !r.archived);
  const archived = data.relationships.filter((r) => r.archived);

  function addRelationship(name: string, relation: string): boolean {
    const patch = addRelationshipPatch(data.relationships, name, relation);
    if (!patch) return false;
    onChange(patch);
    return true;
  }

  // Removed with an undo, like the session lists: the note went with it for good before.
  const removeRelationship = useUndoableRemove(data.relationships, (relationships) => onChange({ relationships }));

  function update(index: number, change: Partial<CharacterData["relationships"][number]>) {
    onChange(updateRelationshipPatch(data.relationships, index, change));
  }

  function restoreRelationship(index: number) {
    const patch = restoreRelationshipPatch(data.relationships, index);
    if (patch) onChange(patch);
  }

  return (
    <section className="rounded-lg border border-border bg-bg-surface p-4 space-y-3">
      <h2 className="text-lg font-semibold text-text-base">
        {t("relationships.title")} ({active.length})
      </h2>

      {active.length === 0 && (
        <p className="text-xs text-text-faint">{t("relationships.none")}</p>
      )}

      <div className="space-y-1">
        {data.relationships.map((rel, i) => {
          if (rel.archived) return null;
          return (
            <RelationshipRow
              key={i}
              rel={rel}
              onRelation={(relation) => update(i, { relation })}
              onNotes={(notes) => update(i, { notes })}
              onArchive={() => update(i, { archived: true })}
              onRemove={() => removeRelationship(i, rel.name)}
            />
          );
        })}
      </div>

      <RelationshipAddForm onAdd={addRelationship} />

      {archived.length > 0 && (
        <RelationshipsArchived
          archived={archived}
          onRestore={restoreRelationship}
          showArchived={showArchived}
          onToggle={() => setShowArchived(!showArchived)}
        />
      )}
    </section>
  );
}
