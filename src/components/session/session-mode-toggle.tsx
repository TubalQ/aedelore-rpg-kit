"use client";

import { ScrollText } from "lucide-react";
import { useT } from "@/lib/i18n";
import type { EditorMode } from "@/lib/session/editor-mode";

interface SessionModeToggleProps {
  mode: EditorMode;
  onMode: (mode: EditorMode) => void;
  onOpenSession: () => void;
}

/** Planning or Playing, and in Play the button that opens the session panel. */
export function SessionModeToggle({ mode, onMode, onOpenSession }: SessionModeToggleProps) {
  const { t } = useT();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex w-fit rounded-lg border border-border p-0.5" role="group">
        {(["prep", "play"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => onMode(m)}
            className={`min-h-10 rounded-md px-4 text-sm font-medium transition-colors ${
              mode === m ? "bg-accent-gold text-bg-base" : "text-text-muted hover:text-text-base"
            }`}
          >
            {m === "prep" ? t("session.planning") : t("session.playing")}
          </button>
        ))}
      </div>
      {mode === "play" && (
        <button
          type="button"
          onClick={onOpenSession}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm text-text-muted hover:text-text-base"
        >
          <ScrollText size={16} aria-hidden="true" />
          {t("plan.sessionButton")}
        </button>
      )}
    </div>
  );
}
