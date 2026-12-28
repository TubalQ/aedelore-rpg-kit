"use client";

import { useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { useT, type TranslationKey } from "@/lib/i18n";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { DEFAULT_PLACEMENT_VISIBILITY, STASH_KIND_TABLE, type StashEntry, type StashKind } from "@/lib/schemas/stash";
import type { CharacterRef } from "@/lib/schemas/session";
import type { Visibility } from "@/lib/session/visibility";
import { stashName } from "@/lib/stash/status";
import { useCampaignSessions } from "@/hooks/useSessions";
import { useCampaignCharacters } from "@/hooks/useCampaigns";
import { usePlaceStashEntry } from "@/hooks/useStash";
import { useToastStore } from "@/stores/toast-store";
import { VisibilityChoice } from "@/components/session/cards/visibility-choice";
import { GiveForm } from "./stash-give-form";

export type PlaceMode = "place" | "give";

interface StashPlaceDialogProps {
  campaignId: number;
  entry: StashEntry;
  mode: PlaceMode;
  onModeChange: (mode: PlaceMode) => void;
  onClose: () => void;
}

// An enemy template is never placed (the detail view offers no Place for it);
// its hint says where it goes instead.
const PLACE_HINT_KEYS: Record<StashKind, TranslationKey> = {
  quest: "stash.placeHint",
  equipment: "stash.placeHint",
  npc: "stash.placeHintNpc",
  enemy: "stash.enemyFromCombat",
  place: "stash.placeHintPlace",
};

const NO_CHARACTERS: readonly CharacterRef[] = [];

const field = "min-h-11 rounded-lg border border-border bg-bg-base px-3 text-sm text-text-base focus:border-accent-gold focus:outline-none";

/** Put a stash entry somewhere: in a session scene, or on characters. */
export function StashPlaceDialog({ campaignId, entry, mode, onModeChange, onClose }: StashPlaceDialogProps) {
  const { t } = useT();
  const addToast = useToastStore((s) => s.addToast);
  const name = stashName(entry);
  const giveable = STASH_KIND_TABLE[entry.kind].giveable;
  const dialog = useRef<HTMLDivElement>(null);
  useDialogFocus(dialog, true, onClose);

  const tab = (m: PlaceMode) =>
    `flex-1 min-h-10 rounded-md text-sm transition-colors ${mode === m ? "bg-bg-elevated text-text-base font-medium" : "text-text-muted hover:text-text-base"}`;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={t("stash.dialogTitle")}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-t-2xl border border-border bg-bg-surface p-5 sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-faint">{t("stash.dialogTitle")}</p>
            <h2 className="font-display text-xl font-bold text-text-base">{name}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label={t("common.close")} className="flex h-9 w-9 items-center justify-center rounded-lg text-text-muted hover:text-text-base">
            <X size={18} />
          </button>
        </div>
        {/* An entry that cannot be handed out (an NPC) is only placed. */}
        {giveable && (
          <div className="flex gap-1 rounded-lg border border-border bg-bg-base p-1" role="tablist">
            <button type="button" role="tab" aria-selected={mode === "place"} className={tab("place")} onClick={() => onModeChange("place")}>
              {t("stash.place")}
            </button>
            <button type="button" role="tab" aria-selected={mode === "give"} className={tab("give")} onClick={() => onModeChange("give")}>
              {t("stash.give")}
            </button>
          </div>
        )}
        {mode === "place" || !giveable ? (
          <PlaceForm campaignId={campaignId} entry={entry} onDone={() => { addToast(t("stash.placedToast", { name }), "success"); onClose(); }} />
        ) : (
          <GiveForm campaignId={campaignId} entry={entry} onDone={(who) => { addToast(t("stash.givenToast", { name, who }), "success"); onClose(); }} />
        )}
      </div>
    </div>
  );
}

function PlaceForm({ campaignId, entry, onDone }: { campaignId: number; entry: StashEntry; onDone: () => void }) {
  const { t } = useT();
  const { data: sessions } = useCampaignSessions(campaignId);
  const place = usePlaceStashEntry(campaignId);
  // Locked sessions refuse new placements, so they are not offered.
  const open = useMemo(() => (sessions ?? []).filter((s) => s.status !== "locked").sort((a, b) => b.sessionNumber - a.sessionNumber), [sessions]);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [scene, setScene] = useState(-1);
  // The save looks up the ids of the chosen characters (placeStashEntry), as for a session save.
  const [visibility, setVisibility] = useState<Visibility>(() => ({ visibleTo: DEFAULT_PLACEMENT_VISIBILITY, visibleToRefs: [] }));
  const { data: characters } = useCampaignCharacters(campaignId);
  const roster = characters ?? NO_CHARACTERS;
  const [notes, setNotes] = useState("");
  const session = open.find((s) => s.id === sessionId) ?? open[0];
  const encounters = session?.encounters ?? [];

  if (sessions && open.length === 0) return <p className="text-sm text-text-faint">{t("stash.noSessions")}</p>;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!session) return;
    const enc = encounters[scene];
    place.mutate(
      {
        id: entry.id,
        placement: {
          sessionId: session.id,
          plannedLocation: enc ? enc.location || enc.name : "",
          day: enc?.day ?? null,
          time: enc?.time ?? null,
          visibleTo: visibility.visibleTo,
          notes: notes.trim(),
        },
      },
      { onSuccess: onDone },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <p className="text-xs text-text-faint">{t(PLACE_HINT_KEYS[entry.kind])}</p>
      <label className="flex min-w-0 flex-col gap-1.5 text-xs text-text-muted">
        {t("stash.session")}
        <select className={`${field} w-full`} value={session?.id ?? ""} onChange={(e) => { setSessionId(Number(e.target.value)); setScene(-1); }}>
          {open.map((s) => (
            <option key={s.id} value={s.id}>
              {s.sessionNumber}. {s.title || t("stash.session")}
            </option>
          ))}
        </select>
      </label>
      <label className="flex min-w-0 flex-col gap-1.5 text-xs text-text-muted">
        {t("stash.scene")}
        <select className={`${field} w-full`} value={scene} onChange={(e) => setScene(Number(e.target.value))}>
          <option value={-1}>{t("stash.noScene")}</option>
          {encounters.map((enc, i) => (
            <option key={i} value={i}>
              {enc.name || enc.location || `#${i + 1}`}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="flex flex-col gap-1.5 text-xs text-text-muted">
        <legend className="mb-1.5">{t("visibility.title")}</legend>
        <VisibilityChoice value={visibility} roster={roster} disabled={false} onChange={setVisibility} />
      </fieldset>
      <input className={field} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} placeholder={t("stash.dmNote")} aria-label={t("stash.dmNote")} />
      <button type="submit" disabled={!session || place.isPending} className="min-h-11 rounded-lg bg-accent-gold px-4 text-sm font-semibold text-bg-base disabled:opacity-50">
        {t("stash.placeAction")}
      </button>
    </form>
  );
}
