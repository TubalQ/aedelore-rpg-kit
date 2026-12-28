"use client";

// The wiki editor's toolbar: a button that keeps the editor's selection
// (mouse down does not take focus) and a thin divider between groups.

import type { ReactElement } from "react";

const TOOLBAR_BTN =
  "px-2 py-1 rounded text-sm font-medium transition-colors text-text-muted hover:text-text-base hover:bg-bg-elevated";
const TOOLBAR_BTN_ACTIVE = "bg-accent-gold/20 text-accent-gold";

export function ToolbarButton({
  label,
  active,
  onClick,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
}): ReactElement {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`${TOOLBAR_BTN} ${active ? TOOLBAR_BTN_ACTIVE : ""}`}
    >
      {label}
    </button>
  );
}

export function Separator(): ReactElement {
  return <div className="w-px h-5 bg-border mx-1" />;
}
