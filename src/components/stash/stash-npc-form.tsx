"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n";
import type { StashNpc } from "@/lib/schemas/stash";
import { AutoTextarea } from "@/components/ui/auto-textarea";

interface StashNpcFormProps {
  initial?: StashNpc;
  submitLabel: string;
  isPending: boolean;
  onSubmit: (data: StashNpc) => void;
  onCancel: () => void;
}

const field = "rounded-lg border border-border bg-bg-base px-3 text-text-base focus:border-accent-gold focus:outline-none";

/** Name, role and description of an NPC: what every session placing it shares. */
export function StashNpcForm({ initial, submitLabel, isPending, onSubmit, onCancel }: StashNpcFormProps) {
  const { t } = useT();
  const [name, setName] = useState(initial?.name ?? "");
  const [role, setRole] = useState(initial?.role ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onSubmit({ name: name.trim(), role: role.trim(), description: description.trim() });
      }}
    >
      <label className="flex flex-col gap-1.5 text-xs text-text-muted">
        {t("stash.namePlaceholder")}
        <input value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={200} className={`${field} min-h-11 font-display text-lg`} />
      </label>
      <label className="flex flex-col gap-1.5 text-xs text-text-muted">
        {t("stash.npcRole")}
        <input value={role} onChange={(e) => setRole(e.target.value)} maxLength={200} className={`${field} min-h-11 text-sm`} />
      </label>
      <label className="flex flex-col gap-1.5 text-xs text-text-muted">
        {t("common.description")}
        <AutoTextarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} className={`${field} py-2 text-sm`} />
      </label>
      <p className="text-xs text-text-faint">{t("stash.npcShared")}</p>
      <div className="flex gap-2">
        <button type="submit" disabled={isPending || !name.trim()} className="min-h-10 rounded-lg bg-accent-gold px-4 text-sm font-semibold text-bg-base disabled:opacity-50">
          {submitLabel}
        </button>
        <button type="button" onClick={onCancel} className="min-h-10 rounded-lg border border-border px-4 text-sm text-text-muted">
          {t("common.cancel")}
        </button>
      </div>
    </form>
  );
}
