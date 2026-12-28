"use client";

import { errorMessage } from "@/lib/api/error-message";
import { useT, tRace, tClass, tReligion, tRaisingBonuses } from "@/lib/i18n";
import { gameText } from "@/lib/i18n/game-terms";
import { RACE_NAMES, RACES, type Race } from "@/lib/domain/races";
import { CHOOSABLE_CLASS_NAMES, CLASSES, type CharacterClass } from "@/lib/domain/classes";
import { CHOOSABLE_RELIGION_NAMES, RELIGIONS, type Religion } from "@/lib/domain/religions";
import { computeStartingStats } from "@/lib/domain/starting-data";
import type { CreateCharacterWizard } from "@/hooks/useCreateCharacterWizard";
import { Avatar } from "./avatar";

/** The wizard's second step: race, class and religion, with the starting stats they give. */
export function CreateRaceClassStep({ wizard }: { wizard: CreateCharacterWizard }) {
  const { t, locale } = useT();
  const { name, avatarSeed, avatarImage, race, setRace, cls, setCls, religion, setReligion, validationError, setValidationError, create } = wizard;

  const raceData = race ? RACES[race as Race] : null;
  const classData = cls ? CLASSES[cls as CharacterClass] : null;
  const religionData = religion ? RELIGIONS[religion as Religion] : null;

  const previewStats = computeStartingStats(
    (race || null) as Race | null,
    (cls || null) as CharacterClass | null,
    religion || null,
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3 mb-2">
        <Avatar seed={avatarSeed} imageUrl={avatarImage} size={48} />
        <div>
          <h3 className="text-lg font-semibold text-text-base [overflow-wrap:anywhere]">{name}</h3>
          <p className="text-xs text-text-muted">{t("character.chooseRaceClassReligion")}</p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="wizard-race" className="block text-sm text-text-muted mb-1">{t("raceClass.race")}</label>
          <select
            id="wizard-race"
            value={race}
            onChange={(e) => { setRace(e.target.value); setValidationError(""); }}
            className="w-full rounded-lg border border-border bg-bg-surface px-3 py-2 text-sm text-text-base"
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
          <label htmlFor="wizard-cls" className="block text-sm text-text-muted mb-1">{t("raceClass.class")}</label>
          <select
            id="wizard-cls"
            value={cls}
            onChange={(e) => { setCls(e.target.value); setValidationError(""); }}
            className="w-full rounded-lg border border-border bg-bg-surface px-3 py-2 text-sm text-text-base"
          >
            <option value="">{t("raceClass.selectClass")}</option>
            {CHOOSABLE_CLASS_NAMES.map((c) => (
              <option key={c} value={c}>{tClass(c, locale)}</option>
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
          <label htmlFor="wizard-religion" className="block text-sm text-text-muted mb-1">{t("raceClass.religion")}</label>
          <select
            id="wizard-religion"
            value={religion}
            onChange={(e) => setReligion(e.target.value)}
            className="w-full rounded-lg border border-border bg-bg-surface px-3 py-2 text-sm text-text-base"
          >
            <option value="">{t("character.selectReligion")}</option>
            {CHOOSABLE_RELIGION_NAMES.map((r) => (
              <option key={r} value={r}>{tReligion(r, locale)}</option>
            ))}
          </select>
          {religionData && (
            <div className="mt-2 text-xs text-text-faint space-y-0.5">
              <p className="italic">{gameText("religions", locale)(religionData.deity)}</p>
              <p className="text-[10px]">{tRaisingBonuses(religionData.bonuses, locale)}</p>
            </div>
          )}
        </div>
      </div>

      {(race || cls) && (
        <div className="rounded-lg border border-border bg-bg-elevated p-3">
          <p className="text-xs text-text-muted mb-2 font-medium">{t("character.startStats")}</p>
          <div className="flex flex-wrap gap-3 text-xs">
            <span className="text-accent-red">HP: {previewStats.maxHp ?? 0}</span>
            {(previewStats.maxArcana ?? 0) > 0 && (
              <span className="text-accent-purple">{t("spells.arcanaRange", { n: previewStats.arcana ?? 0, max: previewStats.maxArcana ?? 0 })}</span>
            )}
            <span className="text-accent-gold">{t("overview.gold")}: {previewStats.gold ?? 0}</span>
            <span className="text-text-muted">{t("overview.worthiness")}: {previewStats.worthiness ?? 0}</span>
          </div>
        </div>
      )}

      {validationError && <p className="text-sm text-accent-red">{validationError}</p>}
      {create.error && (
        <p role="alert" className="text-sm text-accent-red">
          {t("character.createError", { error: errorMessage(create.error) })}
        </p>
      )}

      <p className="text-xs text-text-faint">
        {t("character.canChangeLater")}
      </p>

    </div>
  );
}
