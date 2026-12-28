"use client";

import { useState } from "react";
import type { SessionReadAloud } from "@/lib/schemas/session";
import { VisibilityPicker } from "./visibility-picker";
import { X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { AutoTextarea } from "@/components/ui/auto-textarea";
import { linkName } from "@/lib/session/scenes";

interface ReadAloudCardProps {
  readAloud: SessionReadAloud;
  mode: "prep" | "play";
  disabled: boolean;
  onUpdate: (patch: Partial<SessionReadAloud>, immediate?: boolean) => void;
  onRemove: () => void;
  placeNames: string[];
  encounterNames: string[];
  npcNames: string[];
}

/**
 * A read-aloud. It has no day and time of its own to set: it is read in its
 * scene, and takes the scene's day and time.
 */
export function ReadAloudCard({
  readAloud, mode, disabled, onUpdate, onRemove,
  placeNames, encounterNames, npcNames,
}: ReadAloudCardProps) {
  const { t } = useT();
  const [expanded, setExpanded] = useState(mode === "prep" || mode === "play");

  const allNames =
    readAloud.linkedType === "place" ? placeNames :
    readAloud.linkedType === "encounter" ? encounterNames :
    readAloud.linkedType === "npc" ? npcNames : [];
  // One option per name: the same stash NPC can stand on several cards, and
  // the reading order links by name the way the scene plan matches it.
  const targetNames = uniqueNames(allNames);
  // A link to a name no card has right now (say mid-rename) stays visible.
  const missingLink =
    readAloud.linkedTo && !targetNames.some((n) => linkName(n) === linkName(readAloud.linkedTo)) ? readAloud.linkedTo : null;

  return (
    <div className="rounded border border-accent-purple/30 bg-accent-purple/5 p-2 space-y-1">
      <div className="flex items-center gap-2">
        <button onClick={() => setExpanded(!expanded)} className="p-2 -m-2 text-xs text-accent-purple shrink-0">
          {expanded ? "▼" : "▶"}
        </button>
        <span className="text-xs text-accent-purple shrink-0">{t("sessionCard.badge.readAloud")}</span>
        <input
          type="text"
          value={readAloud.title}
          onChange={(e) => onUpdate({ title: e.target.value })}
          disabled={disabled}
          className="min-w-0 flex-1 bg-transparent text-sm font-medium text-text-base border-b border-transparent focus:border-accent-purple focus:outline-none disabled:opacity-50"
          placeholder={t("sessionCard.readAloud.titlePlaceholder")} aria-label={t("sessionCard.readAloud.titlePlaceholder")}
        />
        {mode === "play" && (
          <button
            onClick={() => onUpdate({ read: !readAloud.read }, true)}
            disabled={disabled}
            className={`rounded px-2 py-0.5 text-xs shrink-0 ${
              readAloud.read ? "bg-accent-green/10 text-accent-green" : "bg-bg-base text-text-faint"
            } disabled:opacity-50`}
          >
            {readAloud.read ? t("sessionCard.readAloud.read") : t("sessionCard.readAloud.notRead")}
          </button>
        )}
        <VisibilityPicker value={readAloud} disabled={disabled} onChange={(v) => onUpdate(v)} />
        {!disabled && mode === "prep" && (
          <button onClick={onRemove} aria-label={t("sessionCard.removeCard", { name: readAloud.title || "" }).trim()} className="p-2 -m-2 text-accent-red hover:text-accent-red shrink-0"><X size={14} /></button>
        )}
      </div>
      {expanded && (
        <div className="ml-5 space-y-1">
          <AutoTextarea
            value={readAloud.text}
            onChange={(e) => onUpdate({ text: e.target.value })}
            disabled={disabled}
            rows={4}
            className="w-full rounded border border-border bg-bg-base px-2 py-1 text-xs text-text-base disabled:opacity-50 focus:outline-none italic"
            placeholder={t("sessionCard.readAloud.textPlaceholder")} aria-label={t("sessionCard.readAloud.textPlaceholder")}
          />
          {/* Link the boxed text to a place, encounter or NPC so it nests
              under its trigger in the reading order. */}
          {mode === "prep" && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] text-text-faint">{t("sessionCard.readAloud.linkLabel")}</span>
              <select
                value={readAloud.linkedType ?? ""}
                onChange={(e) => onUpdate({ linkedType: e.target.value || null, linkedTo: "" })}
                disabled={disabled}
                className="rounded border border-border bg-bg-base px-1.5 py-0.5 text-[10px] text-text-muted disabled:opacity-50"
              >
                <option value="">{t("sessionCard.readAloud.linkNone")}</option>
                <option value="place">{t("session.place")}</option>
                <option value="encounter">{t("session.encounter")}</option>
                <option value="npc">{t("session.npc")}</option>
              </select>
              {readAloud.linkedType && (
                <select
                  value={readAloud.linkedTo}
                  onChange={(e) => onUpdate({ linkedTo: e.target.value })}
                  disabled={disabled}
                  className="rounded border border-border bg-bg-base px-1.5 py-0.5 text-[10px] text-text-muted disabled:opacity-50"
                >
                  <option value="">{t("sessionCard.readAloud.linkTargetPlaceholder")}</option>
                  {missingLink && (
                    <option value={missingLink}>{t("sessionCard.readAloud.linkMissing", { name: missingLink })}</option>
                  )}
                  {targetNames.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** The non-empty names, each once (first spelling wins, matched as links are). */
export function uniqueNames(names: string[]): string[] {
  const seen = new Set<string>();
  return names.filter((n) => {
    const key = linkName(n);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
