"use client";

import { useState } from "react";
import type { DmEquipment } from "@/lib/schemas/character";
import { clearedDraft, draftFrom, equipmentFromDraft, type DmEquipmentDraft } from "@/lib/campaign/equipment-draft";

export type DraftUpdate = Partial<DmEquipmentDraft> | ((draft: DmEquipmentDraft) => Partial<DmEquipmentDraft>);

export interface DmEquipmentDraftState {
  open: boolean;
  setOpen: (open: boolean) => void;
  draft: DmEquipmentDraft;
  set: (update: DraftUpdate) => void;
  /** Gives the piece; a form that was not opened with startOpen is emptied and closed. */
  submit: () => void;
  /** onCancel when there is one, otherwise empties and closes the form. */
  cancel: () => void;
}

/** The DM equipment form's open state and fields, and giving the piece. */
export function useDmEquipmentDraft({ initial, startOpen, onGive, onCancel }: {
  initial?: DmEquipment;
  startOpen: boolean;
  onGive: (equipment: DmEquipment) => void;
  onCancel?: () => void;
}): DmEquipmentDraftState {
  const [open, setOpen] = useState(startOpen);
  const [draft, setDraft] = useState<DmEquipmentDraft>(() => draftFrom(initial));

  function set(update: DraftUpdate): void {
    setDraft((d) => ({ ...d, ...(typeof update === "function" ? update(d) : update) }));
  }

  function resetAndClose(): void {
    setDraft(clearedDraft);
    setOpen(false);
  }

  function submit(): void {
    const equipment = equipmentFromDraft(draft);
    if (!equipment) return;
    onGive(equipment);
    if (!startOpen) resetAndClose();
  }

  function cancel(): void {
    if (onCancel) onCancel();
    else resetAndClose();
  }

  return { open, setOpen, draft, set, submit, cancel };
}
