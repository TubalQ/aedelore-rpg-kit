"use client";

import { useState } from "react";
import { RELATION_TYPES } from "@/lib/character/relationships";
import { useT } from "@/lib/i18n";

/** The NPC name and kind for a new relationship; `onAdd` says whether it was added. */
export function RelationshipAddForm({ onAdd }: { onAdd: (name: string, relation: string) => boolean }) {
  const { t } = useT();
  const [name, setName] = useState("");
  const [relation, setRelation] = useState("Neutral");

  function addRelationship() {
    if (!onAdd(name, relation)) return;
    setName("");
    setRelation("Neutral");
  }

  return (
    <div className="flex flex-col sm:flex-row gap-2">
      <input
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && addRelationship()}
        className="flex-1 rounded border border-border bg-bg-base px-2 py-1 text-sm text-text-base focus:outline-none"
        placeholder={t("relationships.npcNamePlaceholder")} aria-label={t("relationships.npcNamePlaceholder")}
      />
      <select
        value={relation}
        onChange={(e) => setRelation(e.target.value)}
        className="w-full sm:w-auto rounded border border-border bg-bg-base px-2 py-1 text-xs text-text-base focus:outline-none"
      >
        {RELATION_TYPES.map((rt) => (
          <option key={rt} value={rt}>{t(`relation.${rt}`)}</option>
        ))}
      </select>
      <button
        onClick={addRelationship}
        disabled={!name.trim()}
        className="w-full sm:w-auto rounded bg-accent-gold/20 px-3 py-1 text-xs text-accent-gold hover:bg-accent-gold/30 disabled:opacity-50"
      >
        + {t("common.add")}
      </button>
    </div>
  );
}
