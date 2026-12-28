"use client";

import { AutoTextarea } from "@/components/ui/auto-textarea";
import { useT } from "@/lib/i18n";

interface CampaignEditFormProps {
  name: string;
  description: string;
  onName: (name: string) => void;
  onDescription: (description: string) => void;
  pending: boolean;
  onSave: () => void;
  onCancel: () => void;
}

/** The campaign's name and description while the DM edits them. */
export function CampaignEditForm({ name, description, onName, onDescription, pending, onSave, onCancel }: CampaignEditFormProps) {
  const { t } = useT();
  return (
    <div className="space-y-3">
      <input
        type="text"
        value={name}
        onChange={(e) => onName(e.target.value)}
        maxLength={100}
        className="w-full rounded-lg border border-border bg-bg-base px-3 py-2 text-xl font-bold text-text-base focus:border-accent-gold focus:outline-none focus:ring-1 focus:ring-accent-gold"
      />
      <AutoTextarea
        value={description}
        onChange={(e) => onDescription(e.target.value)}
        maxLength={2000}
        rows={3}
        className="w-full rounded-lg border border-border bg-bg-base px-3 py-2 text-text-base focus:border-accent-gold focus:outline-none focus:ring-1 focus:ring-accent-gold"
      />
      <div className="flex gap-2">
        <button
          onClick={onSave}
          disabled={pending}
          className="rounded-lg bg-accent-gold px-4 py-2 text-sm font-semibold text-bg-base hover:bg-accent-gold/80 disabled:opacity-50"
        >
          {t("common.save")}
        </button>
        <button
          onClick={onCancel}
          className="rounded-lg border border-border px-4 py-2 text-sm text-text-muted hover:bg-bg-surface"
        >
          {t("common.cancel")}
        </button>
      </div>
    </div>
  );
}
