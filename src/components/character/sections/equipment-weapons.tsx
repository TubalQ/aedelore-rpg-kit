"use client";

import { useState } from "react";
import type { CharacterData } from "@/lib/schemas/character";
import { computeWeaponAtk, equippedWeaponAtk } from "@/lib/domain/bonus-calc";
import { signed } from "@/lib/domain/creatures";
import { weaponSlots, equipWeaponPatch, searchWeapons, takeOffWeaponPatch, unequipWeaponPatch } from "@/lib/character/equipment";
import { useT, tWeaponType } from "@/lib/i18n";

interface EquipmentWeaponsProps {
  data: CharacterData;
  /** The search equips any base weapon; else taking one off puts it in the pack. */
  freePick: boolean;
  onChange: (partial: Partial<CharacterData>) => void;
}

/** The equipped weapons, and the search that equips a base weapon where the sheet picks freely. */
export function EquipmentWeapons({ data, freePick, onChange }: EquipmentWeaponsProps) {
  const { t, locale } = useT();
  const [weaponSearch, setWeaponSearch] = useState("");

  function equipWeapon(weaponName: string) {
    const patch = equipWeaponPatch(data, weaponName);
    if (!patch) return;
    onChange(patch);
    setWeaponSearch("");
  }

  const filteredWeapons = searchWeapons(weaponSearch);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium text-text-muted">
          {t("equipment.weapons")} ({data.equippedWeapons.length}/{weaponSlots()})
        </h3>
      </div>

      {data.equippedWeapons.map((w, i) => {
        const atk = equippedWeaponAtk(w, data);
        return (
          <div key={i} className="flex items-center gap-3 min-w-0 rounded-lg border border-border/50 bg-bg-base px-3 py-2.5">
            <div className="flex-1 min-w-0">
              <span className="text-sm font-medium text-text-base">{w.name}</span>
              <div className="flex gap-x-3 gap-y-1 text-xs text-text-faint mt-1 flex-wrap">
                <span className="text-accent-green">{t("stat.atk")} {signed(atk)}</span>
                {w.damage.trim() && <span>{t("stat.dmg")} {w.damage}</span>}
                {w.range.trim() && <span>{t("stat.range")} {w.range}</span>}
                {w.break > 0 && <span>{t("stat.break")} {w.break}</span>}
                {w.advantage && <span className="text-accent-green">{t("stat.adv")}: {w.advantage}</span>}
                {w.disadvantage && <span className="text-accent-red">{t("stat.dis")}: {w.disadvantage}</span>}
                {w.bonuses?.map((b, j) => (
                  <span key={j} className="text-accent-green">{signed(b.value)} {b.stat}</span>
                ))}
              </div>
              {w.specialEffect && (
                <p className="text-xs text-accent-purple mt-1">{w.specialEffect}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onChange(freePick ? unequipWeaponPatch(data, i) : takeOffWeaponPatch(data, i))}
              className="shrink-0 rounded-md border border-border/60 px-2.5 py-1.5 text-xs text-accent-red hover:border-accent-red/60 hover:text-accent-red transition-colors"
            >
              {t("equipment.unequip")}
            </button>
          </div>
        );
      })}

      {freePick && data.equippedWeapons.length < weaponSlots() && (
        <div className="relative">
          <input
            type="text"
            value={weaponSearch}
            onChange={(e) => setWeaponSearch(e.target.value)}
            className="w-full rounded-md border border-border bg-bg-base px-3 py-2 text-sm text-text-base focus:border-accent-gold/50 focus:outline-none"
            placeholder={t("equipment.searchWeapons")} aria-label={t("equipment.searchWeapons")}
          />
          {filteredWeapons.length > 0 && (
            <div className="absolute z-10 mt-1 w-full max-h-48 overflow-y-auto rounded border border-border bg-bg-surface shadow-lg">
              {filteredWeapons.map((w) => {
                const atk = computeWeaponAtk(w, data);
                return (
                  <button
                    key={w.name}
                    onClick={() => equipWeapon(w.name)}
                    className="w-full text-left px-3 py-1.5 hover:bg-bg-base text-sm"
                  >
                    <span className="text-text-base">{w.name}</span>
                    <span className="text-xs text-text-faint ml-2">
                      {[`${t("stat.atk")} ${signed(atk)}`, w.damage.trim(), tWeaponType(w.subtype, locale).trim()].filter(Boolean).join(" | ")}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
