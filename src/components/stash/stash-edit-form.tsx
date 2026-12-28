"use client";

import { useT } from "@/lib/i18n";
import { StashEnemySchema, StashNpcSchema, StashPlaceSchema, type StashEntry } from "@/lib/schemas/stash";
import { DmEquipmentSchema } from "@/lib/schemas/character";
import { stashName } from "@/lib/stash/status";
import { DmGiveEquipmentForm } from "@/components/campaign/dm-give-equipment-form";
import { StashQuestForm } from "./stash-quest-form";
import { StashNpcForm } from "./stash-npc-form";
import { StashEnemyForm } from "./stash-enemy-form";
import { StashPlaceForm } from "./stash-place-form";

interface StashEditFormProps {
  entry: StashEntry;
  isPending: boolean;
  onSave: (data: Record<string, unknown>) => void;
  onCancel: () => void;
}

/** The form that edits an entry's content, per kind. */
export function StashEditForm({ entry, isPending, onSave, onCancel }: StashEditFormProps) {
  const { t } = useT();
  const common = { submitLabel: t("stash.save"), isPending, onCancel };
  switch (entry.kind) {
    case "npc": {
      const npc = StashNpcSchema.safeParse(entry.data);
      return npc.success ? <StashNpcForm initial={npc.data} onSubmit={onSave} {...common} /> : null;
    }
    case "enemy": {
      const enemy = StashEnemySchema.safeParse(entry.data);
      return enemy.success ? <StashEnemyForm initial={enemy.data} onSubmit={onSave} {...common} /> : null;
    }
    case "place": {
      const place = StashPlaceSchema.safeParse(entry.data);
      return place.success ? <StashPlaceForm initial={place.data} onSubmit={onSave} {...common} /> : null;
    }
    case "quest":
      return <StashQuestForm initial={{ name: stashName(entry), description: String(entry.data.description ?? "") }} onSubmit={onSave} {...common} />;
    case "equipment": {
      const eq = DmEquipmentSchema.safeParse(entry.data);
      return eq.success ? <DmGiveEquipmentForm initial={eq.data} startOpen onGive={(data) => onSave(data)} {...common} /> : null;
    }
  }
}
