"use client";

import { useId } from "react";
import type { CharacterData } from "@/lib/schemas/character";
import { RACE_NAMES, RACES } from "@/lib/domain/races";
import { CHOOSABLE_CLASS_NAMES, CLASSES, isRetiredClass } from "@/lib/domain/classes";
import { CHOOSABLE_RELIGION_NAMES, isRetiredReligion } from "@/lib/domain/religions";
import { choiceOptions } from "@/lib/domain/retired-choice";
import { computeStartingEquipment, statsForNewChoice } from "@/lib/domain/starting-data";
import { gearForNewChoice } from "@/lib/character/starting-gear";
import { RuleHead } from "../rule-head";
import type { Race } from "@/lib/domain/races";
import type { CharacterClass } from "@/lib/domain/classes";
import { useT, tRace, tClass, tReligion, tRaisingBonuses } from "@/lib/i18n";

interface RaceClassProps {
  data: CharacterData;
  locked: boolean;
  /** In a campaign only the DM changes Worthiness: a new choice keeps the value the character has. */
  keepWorthiness?: boolean;
  onChange: (partial: Partial<CharacterData>) => void;
}

export function RaceClassSection({ data, locked, keepWorthiness = false, onChange }: RaceClassProps) {
  const { t, locale } = useT();
  const fieldId = useId();
  const raceData = data.race ? RACES[data.race as Race] : null;
  const classData = data.class ? CLASSES[data.class as CharacterClass] : null;

  // The starting stats of a choice, without Worthiness when the DM keeps it.
  function startingStats(race: Race | null, cls: CharacterClass | null): Partial<CharacterData> {
    const { worthiness, ...rest } = statsForNewChoice(race, cls, data.religion, data.potions);
    return keepWorthiness ? rest : { ...rest, worthiness };
  }

  // The new choice's starting gear in place of the starting gear held, which
  // is taken back (worn or from the pack), so changing back and forth never
  // fills the pack; bought gear that was worn goes to the pack.
  function startingGear(race: Race | null, cls: CharacterClass | null): Partial<CharacterData> {
    return gearForNewChoice(data, data.inventory, computeStartingEquipment(cls, race)) ?? {};
  }

  function handleRaceChange(value: string) {
    const race = (value || null) as CharacterData["race"];
    // Changing an already-chosen race resets HP/worthiness/arcana to starting
    // values (and the server changes the gold by the difference in starting
    // gold, goldForNewChoice) - confirm so it isn't a silent footgun. First
    // pick (from empty) needs no warning.
    if (data.race && data.race !== race && !confirm(t("raceClass.resetWarning"))) return;
    const cls = data.class as CharacterClass | null;
    onChange({ race, ...startingStats(race as Race | null, cls), ...startingGear(race as Race | null, cls) });
  }

  function handleClassChange(value: string) {
    const cls = (value || null) as CharacterData["class"];
    // One confirm: leaving a retired class says that it cannot be
    // chosen again, with the reset, in place of the reset warning alone.
    const warning = data.class && isRetiredClass(data.class) ? t("raceClass.retiredWarning", { name: tClass(data.class, locale) }) : t("raceClass.resetWarning");
    if (data.class && data.class !== cls && !confirm(warning)) return;
    const race = data.race as Race | null;
    onChange({
      class: cls,
      ...startingStats(race, cls as CharacterClass | null),
      ...startingGear(race, cls as CharacterClass | null),
      spells: [],
    });
  }

  function handleReligionChange(value: string) {
    const religion = (value || null) as CharacterData["religion"];
    // Leaving a retired religion is for good: confirm it.
    if (data.religion && data.religion !== religion && isRetiredReligion(data.religion) && !confirm(t("raceClass.retiredReligionWarning", { name: tReligion(data.religion, locale) }))) return;
    onChange({ religion });
  }

  // The choosable classes and religions, and a retired one the character has, marked.
  const classOptions = choiceOptions(CHOOSABLE_CLASS_NAMES, data.class, isRetiredClass);
  const religionOptions = choiceOptions(CHOOSABLE_RELIGION_NAMES, data.religion, isRetiredReligion);

  return (
    <section id="race-class" className="scroll-mt-4 rounded-lg border border-border bg-bg-surface p-4 space-y-4">
      <RuleHead
        label={t("raceClass.title")}
        right={locked ? <span className="text-xs px-2 py-0.5 rounded-full bg-accent-gold/10 text-accent-gold">{t("common.locked")}</span> : undefined}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor={`${fieldId}-race`} className="block text-sm text-text-muted mb-1">{t("raceClass.race")}</label>
          <select
            id={`${fieldId}-race`}
            value={data.race ?? ""}
            onChange={(e) => handleRaceChange(e.target.value)}
            disabled={locked}
            className="w-full rounded-lg border border-border bg-bg-base px-3 py-2 text-sm text-text-base disabled:opacity-50"
          >
            <option value="">{t("raceClass.selectRace")}</option>
            {RACE_NAMES.map((r) => (
              <option key={r} value={r}>{tRace(r, locale)}</option>
            ))}
          </select>
          {raceData && (
            <div className="mt-2 text-xs text-text-faint space-y-0.5">
              <p>HP: {raceData.startingEquipment.hp} | {t("overview.worthiness")}: {raceData.startingEquipment.worthiness}</p>
              <p className="text-[10px]">{tRaisingBonuses(raceData.bonuses, locale)}</p>
            </div>
          )}
        </div>

        <div>
          <label htmlFor={`${fieldId}-class`} className="block text-sm text-text-muted mb-1">{t("raceClass.class")}</label>
          <select
            id={`${fieldId}-class`}
            value={data.class ?? ""}
            onChange={(e) => handleClassChange(e.target.value)}
            disabled={locked}
            className="w-full rounded-lg border border-border bg-bg-base px-3 py-2 text-sm text-text-base disabled:opacity-50"
          >
            <option value="">{t("raceClass.selectClass")}</option>
            {classOptions.map((c) => (
              <option key={c.name} value={c.name}>{c.retired ? `${tClass(c.name, locale)} ${t("raceClass.retired")}` : tClass(c.name, locale)}</option>
            ))}
          </select>
          {classData && (
            <div className="mt-2 text-xs text-text-faint space-y-0.5">
              <p>HP+{classData.startingEquipment.hpBonus} | {t("overview.gold")}: {classData.startingEquipment.gold} | {classData.abilityType === "arcana" ? t("overview.arcana") : t("spells.abilities")}</p>
              <p className="text-[10px]">{tRaisingBonuses(classData.bonuses, locale)}</p>
            </div>
          )}
        </div>

        <div>
          <label htmlFor={`${fieldId}-religion`} className="block text-sm text-text-muted mb-1">{t("raceClass.religion")}</label>
          <select
            id={`${fieldId}-religion`}
            value={data.religion ?? ""}
            onChange={(e) => handleReligionChange(e.target.value)}
            disabled={locked}
            className="w-full rounded-lg border border-border bg-bg-base px-3 py-2 text-sm text-text-base disabled:opacity-50"
          >
            <option value="">{t("raceClass.selectReligion")}</option>
            {religionOptions.map((r) => (
              <option key={r.name} value={r.name}>{r.retired ? `${tReligion(r.name, locale)} ${t("raceClass.retiredReligion")}` : tReligion(r.name, locale)}</option>
            ))}
          </select>
        </div>
      </div>
    </section>
  );
}
