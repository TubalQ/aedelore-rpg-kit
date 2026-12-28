"use client";

import { useRef, useState } from "react";
import { usePermanentDelete, type TrashCategory } from "@/hooks/useTrash";
import { deleteClick, trashRowKey } from "@/lib/trash/trash";

/**
 * The trash's two-click permanent delete: the first click arms the row, a
 * later one deletes it for good (deleteClick). Gives the armed row's key.
 */
export function useTrashConfirm(): {
  confirmId: string | null;
  handleDelete: (type: TrashCategory, id: number) => void;
} {
  const permanentDelete = usePermanentDelete();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const armedAtRef = useRef(0);

  function handleDelete(type: TrashCategory, id: number) {
    const key = trashRowKey(type, id);
    const step = deleteClick(confirmId, key, armedAtRef.current, Date.now());
    if (step === "arm") {
      setConfirmId(key);
      armedAtRef.current = Date.now();
      return;
    }
    if (step === "wait") return;
    permanentDelete.mutate({ type, id });
    setConfirmId(null);
  }

  return { confirmId, handleDelete };
}
