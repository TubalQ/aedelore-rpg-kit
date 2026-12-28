"use client";

import { useRef } from "react";
import { useUndoableRemove } from "@/hooks/useUndoableRemove";
import { useT } from "@/lib/i18n";
import { useToastStore } from "@/stores/toast-store";
import { editPlace, rememberedFor, renameStep, renameUnlinkedPlace, type ClearedName } from "@/lib/session/rename";
import { linkName, ownPlaceNames } from "@/lib/session/place-refs";
import type { StashPlaceOption } from "@/lib/stash/pick";
import { editNpc, linksTo, npcNameTaken, NPC_LINK_KEYS } from "@/lib/session/npc-links";
import type {
  ContentKind, PlaceRef, SessionData, SessionEncounter, SessionEquipment, SessionItem, SessionNpc, SessionPlace, SessionReadAloud,
} from "@/lib/schemas/session";
import { readAloudsInSceneTime, type Scene } from "@/lib/session/scenes";
import { newEncounter, newItem, newNpc, newPlace, newReadAloud, newSessionEquipment } from "@/lib/schemas/session";

/** The data array each content kind lives in. */
export const CONTENT_KEY = {
  place: "places",
  encounter: "encounters",
  npc: "npcs",
  item: "items",
  equipment: "equipment",
  readAloud: "readAloud",
} as const satisfies Record<ContentKind, keyof SessionData>;

export type ContentKey = (typeof CONTENT_KEY)[ContentKind];
export type PlaceLinkedKey = Exclude<ContentKey, "places">;

export type ContentWhen = { day: string | null; time: string | null; place?: string };

/**
 * Add, edit, move and remove session content. One implementation for the
 * planning view: renames of scenes and NPCs relink what points at them by
 * name, links to a place carry its id, and every removal can be undone from
 * the toast. `stashPlaces` are the campaign's places: the place lists offer
 * them all, and picking one the session does not visit adds a visit.
 */
export function useSessionContent(
  data: SessionData,
  /** `immediate`: a discrete action (a button in play) saves at once instead of after the pause. */
  onDataChange: (patch: Partial<SessionData>, immediate?: boolean) => void,
  stashPlaces: readonly StashPlaceOption[] = [],
) {
  const { t } = useT();
  const placeNames = [...new Set([...data.places.map((p) => p.name), ...stashPlaces.map((p) => p.name)].filter((n) => n.trim()))];

  /**
   * The ref a link to the place called `name` gets: the session's visit with
   * an id, else the stash place, unless the session has its own copy of the
   * place (ownPlaceNames), as the server links it.
   */
  function refFor(name: string): PlaceRef | null {
    if (!name.trim()) return null;
    const visit = data.places.find((p) => p.stashId !== null && linkName(p.name) === linkName(name));
    if (visit?.stashId) return { id: visit.stashId, name };
    if (ownPlaceNames(data.places).has(linkName(name))) return null;
    const place = stashPlaces.find((p) => linkName(p.name) === linkName(name));
    return place ? { id: place.id, name } : null;
  }

  /** A visit to the stash place called `name` when the session has none: picking a place visits it. */
  function visitFor(name: string, day: string | null, time: string | null): SessionPlace | null {
    if (!name.trim() || data.places.some((p) => linkName(p.name) === linkName(name))) return null;
    const place = stashPlaces.find((p) => linkName(p.name) === linkName(name));
    return place ? newPlace({ stashId: place.id, name: place.name, description: place.description, day, time }) : null;
  }

  /** Adds the visit a scene's place needs (the scene form calls it when the place field is left). */
  function visitIfNeeded(name: string, day: string | null, time: string | null) {
    const visit = visitFor(name, day, time);
    if (visit) onDataChange({ places: [...data.places, visit] });
  }

  /** Adds new content and returns its index in its array. */
  function add(kind: ContentKind, when: ContentWhen, init: Record<string, unknown> = {}): number {
    const base = { day: when.day, time: when.time };
    const place = when.place ?? "";
    const ref = refFor(place);
    if (kind === "place") onDataChange({ places: [...data.places, newPlace({ ...base, ...init })] });
    else if (kind === "encounter") onDataChange({ encounters: [...data.encounters, newEncounter({ ...base, location: place, locationRef: ref, ...init })] });
    else if (kind === "npc") onDataChange({ npcs: [...data.npcs, newNpc({ ...base, plannedLocation: place, plannedLocationRef: ref, ...init })] });
    else if (kind === "item") onDataChange({ items: [...data.items, newItem({ ...base, plannedLocation: place, plannedLocationRef: ref, ...init })] });
    else if (kind === "equipment") onDataChange({ equipment: [...data.equipment, newSessionEquipment({ ...base, plannedLocation: place, plannedLocationRef: ref, ...init })] });
    else onDataChange({ readAloud: [...data.readAloud, newReadAloud({ ...base, linkedType: place ? "place" : null, linkedTo: place, linkedRef: ref, ...init })] });
    return data[CONTENT_KEY[kind]].length;
  }

  const removers = {
    place: useUndoableRemove(data.places, (places) => onDataChange({ places })),
    encounter: useUndoableRemove(data.encounters, (encounters) => onDataChange({ encounters })),
    npc: useUndoableRemove(data.npcs, (npcs) => onDataChange({ npcs })),
    item: useUndoableRemove(data.items, (items) => onDataChange({ items })),
    equipment: useUndoableRemove(data.equipment, (equipment) => onDataChange({ equipment })),
    readAloud: useUndoableRemove(data.readAloud, (readAloud) => onDataChange({ readAloud })),
  };

  function remove(kind: ContentKind, index: number) {
    const el = data[CONTENT_KEY[kind]][index] as { name?: string; title?: string } | undefined;
    removers[kind](index, (kind === "readAloud" ? el?.title : el?.name) ?? "");
  }

  // Relink readAloud/eventLog/turningPoints whose linkedType matches when an
  // npc/encounter is renamed, so links don't silently break (mirrors places).
  // Matched as the scene plan matches them: trimmed and in any case.
  function relinkOnRename(linkType: "npc" | "encounter", oldName: string, newName: string): Partial<SessionData> {
    const hit = (x: unknown): boolean => linksTo(x, linkType, oldName);
    // Only the lists with a link to the renamed thing.
    const out: Partial<SessionData> = {};
    for (const key of NPC_LINK_KEYS) {
      const list = data[key];
      if (list.some(hit)) Object.assign(out, { [key]: list.map((x) => (hit(x) ? { ...x, linkedTo: newName } : x)) });
    }
    return out;
  }

  // Which name a rename moves references from: never an empty one, and a
  // cleared name carries over to the next one typed. See lib/session/rename.ts.
  const cleared = useRef<{ encounter: ClearedName | null; npc: ClearedName | null; place: ClearedName | null }>({ encounter: null, npc: null, place: null });
  function cascadeFrom(kind: "encounter" | "npc" | "place", index: number, length: number, oldName: string, newName: string): string | null {
    const step = renameStep(oldName, newName, rememberedFor(cleared.current[kind], index, length));
    cleared.current[kind] = step.remember === null ? null : { index, length, name: step.remember };
    return step.from;
  }

  // Visits of one stash place share its name and description, and the links
  // to it carry its id, so a rename moves nothing else: the save renames the
  // place and its links everywhere. A visit stored before places were in the
  // stash has no id yet, and its rename still moves the links by name.
  function updatePlace(index: number, patch: Partial<SessionPlace>, immediate = false) {
    const visit = data.places[index];
    if (patch.name !== undefined && patch.name !== visit.name && visit.stashId === null) {
      const from = cascadeFrom("place", index, data.places.length, visit.name, patch.name);
      const renamed = from === null ? { places: data.places.map((p, i) => (i === index ? { ...p, name: patch.name ?? p.name } : p)) } : renameUnlinkedPlace(data, index, from, patch.name);
      const places = (renamed.places ?? data.places).map((p, i) => (i === index ? { ...p, ...patch } : p));
      onDataChange({ ...renamed, places }, immediate);
      return;
    }
    onDataChange({ places: editPlace(data.places, index, patch) }, immediate);
  }

  function updateEncounter(index: number, patch: Partial<SessionEncounter>, immediate = false) {
    const oldName = data.encounters[index].name;
    const encounters = data.encounters.map((e, i) => (i === index ? { ...e, ...patch } : e));
    if (patch.name !== undefined && patch.name !== oldName) {
      const newName = patch.name;
      const from = cascadeFrom("encounter", index, data.encounters.length, oldName, newName);
      if (from === null) {
        onDataChange({ encounters }, immediate);
        return;
      }
      // Items may be linked to the encounter by name; keep them in the scene.
      // Only lists that actually change are sent.
      const changed: Partial<SessionData> = { encounters };
      if (data.items.some((it) => it.plannedLocation === from)) {
        changed.items = data.items.map((it) => (it.plannedLocation === from ? { ...it, plannedLocation: newName } : it));
      }
      if (data.equipment.some((eq) => eq.plannedLocation === from)) {
        changed.equipment = data.equipment.map((eq) => (eq.plannedLocation === from ? { ...eq, plannedLocation: newName } : eq));
      }
      onDataChange({ ...changed, ...relinkOnRename("encounter", from, newName) }, immediate);
      return;
    }
    onDataChange({ encounters }, immediate);
  }

  // Where the links of an NPC being renamed still point, when a step of the
  // typing left them: another NPC had the name typed so far ("Bor" on the way
  // from "Bo" to "Boris"). The next step moves them from there, so typing past
  // another NPC's name does not lose them. Tied to the list length as above.
  const linksLeftAt = useRef<ClearedName | null>(null);
  const linksToast = useRef<number | null>(null);
  function linksLeft(index: number, length: number, at: string | null) {
    const toasts = useToastStore.getState();
    if (linksToast.current !== null) toasts.removeToast(linksToast.current);
    linksToast.current = null;
    linksLeftAt.current = at === null ? null : { index, length, name: at };
    if (at !== null) linksToast.current = toasts.addToast(t("session.npcLinksKept", { name: at }), "info");
  }

  function updateNpc(index: number, patch: Partial<SessionNpc>, immediate = false) {
    const oldName = data.npcs[index].name;
    // Cards of the same stash NPC share name, role and description.
    const npcs = editNpc(data.npcs, index, patch);
    if (patch.name !== undefined && patch.name !== oldName) {
      const length = data.npcs.length;
      const step = cascadeFrom("npc", index, length, oldName, patch.name);
      if (step === null) {
        onDataChange({ npcs }, immediate);
        return;
      }
      const from = rememberedFor(linksLeftAt.current, index, length) ?? step;
      // The links stay when another NPC has the name they point at or the new
      // name: they may be about that one.
      const stashId = data.npcs[index].stashId;
      const renamed = (n: { stashId?: unknown }, i: number): boolean => i === index || (!!stashId && n.stashId === stashId);
      const taken = npcNameTaken(npcs, renamed, from, patch.name);
      const relinked = relinkOnRename("npc", from, patch.name);
      linksLeft(index, length, taken && Object.keys(relinked).length > 0 ? from : null);
      onDataChange(taken ? { npcs } : { npcs, ...relinked }, immediate);
      return;
    }
    onDataChange({ npcs }, immediate);
  }

  function updateItem(index: number, patch: Partial<SessionItem>, immediate = false) {
    onDataChange({ items: data.items.map((it, i) => (i === index ? { ...it, ...patch } : it)) }, immediate);
  }

  function updateEquipment(index: number, patch: Partial<SessionEquipment>, immediate = false) {
    onDataChange({ equipment: data.equipment.map((eq, i) => (i === index ? { ...eq, ...patch } : eq)) }, immediate);
  }

  function updateReadAloud(index: number, patch: Partial<SessionReadAloud>, immediate = false) {
    const current = data.readAloud[index];
    // A new link puts it in another scene, whose day and time it takes.
    const relinked = (readAloud: SessionReadAloud[], places = data.places): SessionReadAloud[] =>
      patch.linkedTo !== undefined || patch.linkedType !== undefined ? readAloudsInSceneTime({ ...data, readAloud, places }) : readAloud;
    // A link to a place takes its id, and a stash place the session does not visit gets a visit.
    if (patch.linkedTo !== undefined && (patch.linkedType ?? current.linkedType) === "place") {
      const linked = { ...patch, linkedRef: refFor(patch.linkedTo) };
      const visit = visitFor(patch.linkedTo, current.day, current.time);
      const places = visit ? [...data.places, visit] : data.places;
      const readAloud = relinked(data.readAloud.map((r, i) => (i === index ? { ...r, ...linked } : r)), places);
      onDataChange(visit ? { readAloud, places } : { readAloud }, immediate);
      return;
    }
    onDataChange({ readAloud: relinked(data.readAloud.map((r, i) => (i === index ? { ...r, ...patch } : r))) }, immediate);
  }

  function patchAt(key: ContentKey, index: number, patch: Record<string, unknown>) {
    const updated = (data[key] as Record<string, unknown>[]).map((el, i) => (i === index ? { ...el, ...patch } : el));
    onDataChange({ [key]: updated });
  }

  function assignToPlace(key: PlaceLinkedKey, index: number, placeName: string) {
    // A place can be visited on several days: keep the entry's own day
    // when there is a visit on it, else take the first.
    const current = (data[key] as { day?: string | null; time?: string | null }[])[index];
    const named = data.places.filter((p) => linkName(p.name) === linkName(placeName) && placeName.trim());
    const place = named.find((p) => current && String(p.day ?? "") === String(current.day ?? "")) ?? named[0];
    const ref = refFor(placeName);
    const patch: Record<string, unknown> = {};
    if (key === "encounters") Object.assign(patch, { location: placeName, locationRef: ref });
    // Must set linkedType too, else place grouping (which scopes by
    // linkedType === "place") won't recognise the link.
    else if (key === "readAloud") Object.assign(patch, { linkedTo: placeName, linkedType: placeName ? "place" : null, linkedRef: ref });
    else Object.assign(patch, { plannedLocation: placeName, plannedLocationRef: ref });
    if (place?.day) patch.day = place.day;
    if (place?.time) patch.time = place.time;
    // A stash place the session does not visit yet gets a visit on the entry's day.
    const visit = visitFor(placeName, current?.day ?? null, current?.time ?? null);
    const updated = (data[key] as Record<string, unknown>[]).map((el, i) => (i === index ? { ...el, ...patch } : el));
    onDataChange(visit ? { [key]: updated, places: [...data.places, visit] } : { [key]: updated });
  }

  /** Puts content in a scene: same place (or the encounter itself for read-alouds), day and time. */
  function moveToScene(key: PlaceLinkedKey, index: number, scene: SessionEncounter) {
    const when = { day: scene.day, time: scene.time };
    if (key === "encounters") return;
    if (key === "readAloud") patchAt(key, index, { ...when, linkedType: "encounter", linkedTo: scene.name, linkedRef: null });
    else patchAt(key, index, { ...when, plannedLocation: scene.location || scene.name, plannedLocationRef: scene.location ? scene.locationRef : null });
  }

  /**
   * Edits a scene. When its day, time or place changes, what is in the scene
   * moves with it, so the links that put it there keep matching.
   */
  function updateScene(scene: Scene, patch: Partial<SessionEncounter>) {
    const old = data.encounters[scene.index];
    const moved = patch.day !== undefined || patch.time !== undefined || (patch.location !== undefined && patch.location !== old.location);
    // The scene form changes one field at a time, so a move never renames.
    if (!moved) {
      updateEncounter(scene.index, patch);
      return;
    }
    const when: Record<string, unknown> = {};
    if (patch.day !== undefined) when.day = patch.day;
    if (patch.time !== undefined) when.time = patch.time;
    // A new place: the scene and what is in it at its place take its name and id.
    const located = patch.location !== undefined ? { ...patch, locationRef: refFor(patch.location) } : patch;
    const atOldPlace = (link: string): boolean => patch.location !== undefined && !!old.location && link === old.location;
    const follow = <T extends Record<string, unknown>>(arr: T[], idx: number[], linkKey: "plannedLocation" | "linkedTo", refKey: string): T[] =>
      arr.map((el, i) => {
        if (!idx.includes(i)) return el;
        const moved = atOldPlace(String(el[linkKey] ?? "")) ? { [linkKey]: patch.location, [refKey]: located.locationRef ?? null } : {};
        return { ...el, ...when, ...moved };
      });
    onDataChange({
      encounters: data.encounters.map((e, i) => (i === scene.index ? { ...e, ...located } : e)),
      npcs: follow(data.npcs, scene.npcs, "plannedLocation", "plannedLocationRef"),
      items: follow(data.items, scene.items, "plannedLocation", "plannedLocationRef"),
      equipment: follow(data.equipment, scene.equipment, "plannedLocation", "plannedLocationRef"),
      readAloud: follow(data.readAloud, scene.readAloud, "linkedTo", "linkedRef"),
    });
  }

  /** Takes content out of every scene (no place, no encounter link). */
  function moveOutOfScene(key: PlaceLinkedKey, index: number) {
    if (key === "encounters") return;
    if (key === "readAloud") patchAt(key, index, { linkedType: null, linkedTo: "", linkedRef: null });
    else patchAt(key, index, { plannedLocation: "", plannedLocationRef: null });
  }

  function changeDay(kind: ContentKind, index: number, day: number | null) {
    patchAt(CONTENT_KEY[kind], index, { day: day ? String(day) : null });
  }

  function changeTime(kind: ContentKind, index: number, time: string | null) {
    patchAt(CONTENT_KEY[kind], index, { time });
  }

  return {
    placeNames, visitIfNeeded, add, remove, updatePlace, updateEncounter, updateNpc, updateItem, updateEquipment, updateReadAloud,
    assignToPlace, moveToScene, moveOutOfScene, updateScene, changeDay, changeTime,
  };
}

export type SessionContent = ReturnType<typeof useSessionContent>;
