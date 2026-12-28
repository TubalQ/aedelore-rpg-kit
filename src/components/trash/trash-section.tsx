"use client";

import { Trash2, RotateCcw, AlertTriangle } from "lucide-react";
import type { TranslationKey } from "@/lib/i18n";
import type { TrashCategory } from "@/hooks/useTrash";
import { trashRowKey } from "@/lib/trash/trash";

/** One kind of thing in the trash: its rows, each with restore and a two-click delete. */
export function TrashSection({
  title,
  items,
  type,
  onRestore,
  onDelete,
  confirmId,
  formatDate,
  t,
}: {
  title: string;
  items: { id: number; name: string; deletedAt: string }[];
  type: TrashCategory;
  onRestore: (id: number) => void;
  onDelete: (id: number) => void;
  confirmId: string | null;
  formatDate: (d: string) => string;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
}) {
  if (items.length === 0) return null;

  return (
    <div>
      <h2 className="font-display text-lg text-text-base mb-3">{title}</h2>
      <div className="space-y-2">
        {items.map((item) => {
          const isConfirming = confirmId === trashRowKey(type, item.id);
          return (
            <div
              key={item.id}
              className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 p-3 bg-bg-surface border border-border rounded-lg"
            >
              <div>
                <span className="text-sm text-text-base">{item.name}</span>
                <span className="ml-3 text-xs text-text-faint">
                  {t("trash.deletedAt", { date: formatDate(item.deletedAt) })}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => onRestore(item.id)}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-accent-green hover:bg-accent-green/10 rounded transition-colors"
                >
                  <RotateCcw size={14} />
                  {t("common.restore")}
                </button>
                <button
                  onClick={() => onDelete(item.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs rounded transition-colors ${
                    isConfirming
                      ? "bg-accent-red/20 text-accent-red"
                      : "text-text-muted hover:text-accent-red hover:bg-accent-red/10"
                  }`}
                >
                  {isConfirming ? <AlertTriangle size={14} /> : <Trash2 size={14} />}
                  {isConfirming ? t("trash.confirmDelete") : t("common.delete")}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
