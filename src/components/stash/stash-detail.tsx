"use client";

import { useState } from "react";
import { Gift, MapPin, Pencil, Trash2, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { STASH_KIND_TABLE, StashEnemySchema, StashNpcSchema, isPlaceableKind, type StashEntry } from "@/lib/schemas/stash";
import type { DmEquipment } from "@/lib/schemas/character";
import { DmEquipmentSchema } from "@/lib/schemas/character";
import { STASH_KIND_LABEL_KEYS, stashName } from "@/lib/stash/status";
import { EQUIPMENT_TYPE_LABEL_KEYS, EQUIPMENT_TYPES, type EquipmentType } from "@/lib/domain/equipment-labels";
import { useDeleteStashEntry, useUpdateStashEntry } from "@/hooks/useStash";
import { useDmCharacterControl } from "@/hooks/useCampaigns";
import { RarityTag } from "./stash-badges";
import { StashEditForm } from "./stash-edit-form";
import { StashWhere } from "./stash-where";
import { StashEnemyUses, StashEnemyView } from "./stash-enemy-view";
import { StashEquipmentView } from "./stash-equipment-view";
import { StashShopFields } from "./stash-shop-fields";
import { getRules } from "@/lib/domain/rules";
import { shopRules } from "@/lib/domain/shop";

interface StashDetailProps {
  campaignId: number;
  entry: StashEntry;
  onPlaceOrGive: (mode: "place" | "give") => void;
  onClose: () => void;
}

export function StashDetail({ campaignId, entry, onPlaceOrGive, onClose }: StashDetailProps) {
  const { t } = useT();
  const [editing, setEditing] = useState(false);
  const update = useUpdateStashEntry(campaignId);
  const remove = useDeleteStashEntry(campaignId);
  const control = useDmCharacterControl(campaignId);
  const name = stashName(entry);
  const inUse = entry.placements.length > 0 || entry.holders.length > 0 || entry.links.length > 0;
  const equipment = entry.kind === "equipment" ? DmEquipmentSchema.safeParse(entry.data) : null;
  const eq: DmEquipment | null = equipment?.success ? equipment.data : null;
  const type = eq?.type as EquipmentType | undefined;
  const npcParsed = entry.kind === "npc" ? StashNpcSchema.safeParse(entry.data) : null;
  const npc = npcParsed?.success ? npcParsed.data : null;
  const enemyParsed = entry.kind === "enemy" ? StashEnemySchema.safeParse(entry.data) : null;
  const enemy = enemyParsed?.success ? enemyParsed.data : null;
  const shop = shopRules(getRules());
  const typeLabel = type && (EQUIPMENT_TYPES as readonly string[]).includes(type) ? ` · ${t(EQUIPMENT_TYPE_LABEL_KEYS[type])}` : "";

  function save(data: Record<string, unknown>) {
    update.mutate({ id: entry.id, data }, { onSuccess: () => setEditing(false) });
  }

  function takeBack(characterId: number, characterName: string) {
    if (!window.confirm(t("stash.takeBackConfirm", { name, who: characterName }))) return;
    control.mutate(
      entry.kind === "quest"
        ? { action: "removeItem", characterId, itemName: name, stashId: entry.id }
        : { action: "removeEquipment", characterId, equipmentName: name, stashId: entry.id },
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-2 border-b border-border px-5 py-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-faint">
            {`${t(STASH_KIND_LABEL_KEYS[entry.kind])}${typeLabel}`}
          </span>
          <div className="flex items-center gap-1">
            {!editing && (
              <button type="button" onClick={() => setEditing(true)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-sm text-text-muted hover:text-text-base">
                <Pencil size={14} aria-hidden="true" />
                {t("stash.edit")}
              </button>
            )}
            <button type="button" onClick={onClose} aria-label={t("common.close")} className="flex h-9 w-9 items-center justify-center rounded-lg text-text-muted hover:text-text-base lg:hidden">
              <X size={18} />
            </button>
          </div>
        </div>
        {!editing && (
          <>
            <h2 className="font-display text-2xl font-bold leading-tight text-text-base">{name}</h2>
            {eq && (
              <div className="flex flex-wrap gap-2">
                <RarityTag rarity={eq.rarity} />
                {eq.baseWeapon && <span className="rounded-full bg-bg-elevated px-2.5 py-0.5 text-xs text-text-muted">{eq.baseWeapon}</span>}
              </div>
            )}
            {(npc?.role || enemy?.role) && <p className="text-sm text-text-muted">{npc?.role || enemy?.role}</p>}
          </>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-5 py-4">
        {editing ? (
          <StashEditForm entry={entry} isPending={update.isPending} onSave={save} onCancel={() => setEditing(false)} />
        ) : (
          <>
            {eq && <StashEquipmentView eq={eq} />}
            {eq && shop && entry.shop && <StashShopFields key={entry.id} campaignId={campaignId} stashId={entry.id} stored={entry.shop} shop={shop} />}
            {enemy && <StashEnemyView enemy={enemy} />}
            {(entry.data.description as string | undefined) && (
              <p className="whitespace-pre-line text-sm leading-relaxed text-text-muted">{String(entry.data.description)}</p>
            )}

            {npc && <p className="text-xs text-text-faint">{t("stash.npcShared")}</p>}
            {entry.kind === "place" && typeof entry.data.wikiSlug === "string" && entry.data.wikiSlug && (
              <p className="text-xs text-text-muted">{t("stash.wikiPage", { slug: entry.data.wikiSlug })}</p>
            )}
            {entry.kind === "place" && <p className="text-xs text-text-faint">{t("stash.placeShared")}</p>}

            {isPlaceableKind(entry.kind) ? (
              <StashWhere entry={entry} onTakeBack={takeBack} pending={control.isPending} />
            ) : (
              <StashEnemyUses entry={entry} />
            )}

            <div className="flex flex-wrap gap-2">
              {isPlaceableKind(entry.kind) && (
                <button type="button" onClick={() => onPlaceOrGive("place")} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-bg-elevated px-4 text-sm text-text-base hover:border-border-hover">
                  <MapPin size={16} aria-hidden="true" />
                  {t("stash.place")}
                </button>
              )}
              {STASH_KIND_TABLE[entry.kind].giveable && (
                <button type="button" onClick={() => onPlaceOrGive("give")} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-accent-gold px-4 text-sm font-semibold text-bg-base hover:bg-accent-gold/85">
                  <Gift size={16} aria-hidden="true" />
                  {t("stash.give")}
                </button>
              )}
            </div>

            <div className="mt-auto border-t border-border pt-4">
              <button
                type="button"
                disabled={inUse || remove.isPending}
                onClick={() => {
                  if (window.confirm(t("stash.deleteConfirm", { name }))) remove.mutate(entry.id, { onSuccess: onClose });
                }}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm text-accent-red hover:bg-accent-red/10 disabled:opacity-40 disabled:hover:bg-transparent"
              >
                <Trash2 size={15} aria-hidden="true" />
                {t("stash.delete")}
              </button>
              {inUse && <p className="mt-1 px-3 text-xs text-text-faint">{t("stash.inUseHint")}</p>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
