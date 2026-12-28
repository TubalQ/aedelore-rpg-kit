"use client";

import { Suspense } from "react";
import { useCharacter } from "@/hooks/useCharacters";
import { useSheetDmControls } from "@/hooks/useSheetDmControls";
import { useCharacterSheetEditing } from "@/hooks/useCharacterSheetEditing";
import { useSheetTab } from "@/hooks/useSheetTab";
import { useSheetGive } from "@/hooks/usePlayerGive";
import { useSheetRest } from "@/hooks/useRest";
import { useSheetUsePotion } from "@/hooks/useUsePotion";
import { VoidTakeoverNotice } from "./sections/void-corruption";
import { TopBand } from "./top-band";
import { StealNotice } from "./steal-notice";
import { getRules } from "@/lib/domain/rules";
import { SheetIdentity } from "./sheet-identity";
import { SheetTabs } from "./sheet-tabs";
import { CombatTab } from "./combat-tab";
import { LoreTab } from "./lore-tab";
import { InventoryTab } from "./inventory-tab";
import { getXpPerPoint } from "@/lib/domain/attributes";
import { useCampaignLive } from "@/hooks/useCampaignLive";
import { useChatCampaign } from "@/hooks/useChat";
import { SaveStatusPill } from "@/components/ui/save-status";
import { OnboardingBanner } from "./onboarding-banner";
import { characterInCampaign } from "@/lib/onboarding/steps";
import { StatusPage } from "@/components/layout/status-page";
import { useT } from "@/lib/i18n";
import { RefreshFailed } from "@/components/ui/refresh-failed";

interface CharacterSheetProps {
  id: number;
}

/** The sheet reads its tab from the URL, which needs a Suspense boundary (useSearchParams). */
export function CharacterSheet({ id }: CharacterSheetProps) {
  return (
    <Suspense fallback={<SheetLoading />}>
      <CharacterSheetBody id={id} />
    </Suspense>
  );
}

function SheetLoading() {
  const { t } = useT();
  return <p className="text-text-muted">{t("character.loading")}</p>;
}

function CharacterSheetBody({ id }: CharacterSheetProps) {
  const { data: raw, isLoading, error } = useCharacter(id);
  // A character in a campaign follows it live: the DM's HP, XP and gifts
  // show up at once instead of on the next poll.
  useCampaignLive(raw?.campaignId ?? 0);
  useChatCampaign(raw?.campaignId ?? 0);
  const [tab, setTab] = useSheetTab();

  const char = raw;
  const { localData, autosave, handleChange, handleImmediate } = useCharacterSheetEditing(id, char?.data);
  // Only the owner of a character in a campaign gives its things away.
  // The campaign's DM on this sheet changes stats through the DM endpoint.
  const dm = useSheetDmControls(id, raw?.campaignId ?? null, raw?.name ?? "", raw?.viewerIsDm === true && !!raw && characterInCampaign(raw));
  const rest = useSheetRest(id, autosave.flush);
  const potionUse = useSheetUsePotion(id, autosave.flush);
  const give = useSheetGive({
    characterId: id,
    campaignId: char?.campaignId ?? null,
    viewerIsDm: char?.viewerIsDm === true,
    raceClassLocked: char?.raceClassLocked === true,
    flush: autosave.flush,
  });

  if (isLoading) {
    return <SheetLoading />;
  }

  // Only an error with nothing loaded is an error page: a failed refresh keeps
  // the sheet and its unsaved edits.
  if (!char) {
    return <StatusPage title="error.notFoundTitle" text="character.loadError" />;
  }

  if (!localData) {
    return <SheetLoading />;
  }

  // DM-läge: kampanjens DM öppnar en spelares blad. Lås kringgås så DM kan redigera
  // låsta sektioner på spelarens vägnar (skrivningen auktoriseras som DM server-side).
  // The bypass is only for editing: the progression shows the real locks, and
  // the DM changes them through the control endpoint, as in Manage.
  const viewerIsDm = char.viewerIsDm === true;
  const raceClassLocked = viewerIsDm ? false : char.raceClassLocked;
  const attributesLocked = viewerIsDm ? false : char.attributesLocked;
  const abilitiesLocked = viewerIsDm ? false : char.abilitiesLocked;
  const xp = char.xp;
  const xpSpent = char.xpSpent;
  const inCampaign = characterInCampaign(char);
  // In a campaign only its DM (also of their own character) changes
  // Worthiness, and the potion counts (the others drink with Use).
  const worthinessReadOnly = inCampaign && char.viewerRunsCampaign !== true;
  // In a campaign whose DM releases the long rest, the owner waits for
  // it; the DM gives one at any time. Only the owner steals.
  const longRestWaits = inCampaign && getRules().rest?.dmReleasesLong === true && char.viewerRunsCampaign !== true && localData.longRestReleasedIn !== char.campaignId;
  const ownerInCampaign = inCampaign && !viewerIsDm;
  // In a campaign, once the character is made, its owner wears what it
  // owns (bought in the shop, equipped from the pack); the DM, a character
  // being made and one outside a campaign pick freely.
  const freePick = !inCampaign || char.viewerRunsCampaign === true || !char.raceClassLocked;
  const name = char.name;

  return (
    <div className="sheet-classic">
      <div className="mx-auto max-w-[1200px] px-[18px] pt-3 sm:px-8 lg:px-12">
        <RefreshFailed error={error} />
      </div>
      <SaveStatusPill status={autosave.status} onRetry={() => void autosave.flush()} error={autosave.failure} />
      <div className="cs-sheet mx-auto max-w-[1200px] px-[18px] sm:px-8 lg:px-12 py-[22px]">
        <SheetIdentity character={char} viewerIsDm={viewerIsDm} />

        <VoidTakeoverNotice name={name} level={localData.voidCorruption} />

        <StealNotice characterId={id} enabled={ownerInCampaign} />

        {!viewerIsDm && (
          <div className="mt-3.5">
            <OnboardingBanner
              characterId={id}
              hasRaceClass={!!localData.race && !!localData.class}
              raceClassLocked={raceClassLocked}
              attributesLocked={attributesLocked}
              abilitiesLocked={abilitiesLocked}
              inCampaign={inCampaign}
              onGoToRaceClass={() => {
                setTab(2);
                // After Sheet II has rendered.
                requestAnimationFrame(() => document.getElementById("race-class")?.scrollIntoView({ behavior: "smooth", block: "start" }));
              }}
            />
          </div>
        )}

        <TopBand
          characterId={id}
          name={name}
          data={localData}
          xp={xp}
          xpSpent={xpSpent}
          raceClassLocked={char.raceClassLocked}
          attributesLocked={char.attributesLocked}
          abilitiesLocked={char.abilitiesLocked}
          inCampaign={inCampaign}
          locksDmHeld={char.locksDmHeld}
          dmLock={dm.dmLock}
          worthinessReadOnly={worthinessReadOnly}
          voidAdjust={dm.voidAdjust}
          rest={rest}
          longRestWaits={longRestWaits}
          potionUse={potionUse}
          potionCountsReadOnly={worthinessReadOnly}
          steal={{ canUse: ownerInCampaign, flush: autosave.flush }}
          shopCampaignId={inCampaign ? char.campaignId : null}
          onChange={handleChange}
          onImmediate={handleImmediate}
        />

        <SheetTabs tab={tab} onSelect={setTab} />

        {tab === 1 && (
          <CombatTab
            characterId={id}
            data={localData}
            attributesLocked={attributesLocked}
            abilitiesLocked={abilitiesLocked}
            xpPointsAvailable={Math.floor((xp - xpSpent) / getXpPerPoint())}
            dmAdjust={dm.dmAdjust}
            freePick={freePick}
            onChange={handleChange}
            onImmediate={handleImmediate}
          />
        )}

        {tab === 2 && (
          <LoreTab data={localData} raceClassLocked={raceClassLocked} keepWorthiness={worthinessReadOnly} onChange={handleChange} onImmediate={handleImmediate} />
        )}

        {tab === 3 && <InventoryTab data={localData} give={give} onChange={handleChange} onImmediate={handleImmediate} />}
      </div>
    </div>
  );
}
