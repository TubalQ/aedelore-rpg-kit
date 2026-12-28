import type { SessionData } from "@/lib/schemas/session";

export type EditorMode = "prep" | "play";

/**
 * The mode a session opens in: Play while an
 * encounter is in progress, so a reload during play lands back at the table;
 * otherwise Planning. A locked session has no mode switch and opens in Planning.
 */
export function initialEditorMode(data: SessionData, locked: boolean): EditorMode {
  if (locked) return "prep";
  return data.encounters.some((e) => e.status === "started") ? "play" : "prep";
}
