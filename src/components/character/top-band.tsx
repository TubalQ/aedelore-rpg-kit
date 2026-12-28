"use client";

import type { CharacterData } from "@/lib/schemas/character";
import { CLASSES } from "@/lib/domain/classes";
import type { CharacterClass } from "@/lib/domain/classes";
import { counterColor, hpFill } from "@/lib/character/top-band";
import { getRules } from "@/lib/domain/rules";
import { AvatarEditor } from "./avatar";
import { countedVoidBonuses } from "@/lib/domain/bonus-calc";
import { VoidVital, type VoidDmAdjust } from "./void-vital";
import { useT, tRace, tClass } from "@/lib/i18n";
import { Vital } from "./top-band-vital";
import { Counter } from "./top-band-counter";
import { TopBandStatbox } from "./top-band-statbox";
import type { DmLock } from "./sections/progression";
import { FoodSelect } from "./top-band-food";
import { TopBandPotions } from "./top-band-potions";
import { TopBandRest } from "./top-band-rest";
import { TopBandSteal } from "./top-band-steal";
import { TopBandShop } from "./top-band-shop";
import type { SheetRest } from "@/hooks/useRest";
import type { SheetUsePotion } from "@/hooks/useUsePotion";

interface TopBandProps {
  characterId: number;
  name: string;
  data: CharacterData;
  xp: number;
  xpSpent: number;
  raceClassLocked: boolean;
  attributesLocked: boolean;
  abilitiesLocked: boolean;
  inCampaign: boolean;
  locksDmHeld: boolean;
  /** DM mode: the progression's lock buttons act as the DM. */
  dmLock?: DmLock;
  /** In a campaign only its DM changes Worthiness; the others see it. */
  worthinessReadOnly: boolean;
  /** The campaign's DM raises and lowers the Void meter; everyone else only sees it. */
  voidAdjust?: VoidDmAdjust;
  /** The Short rest and Long rest buttons. */
  rest: SheetRest;
  /** Long rest waits for the campaign's DM to release it. */
  longRestWaits: boolean;
  /** The potions' Use buttons. */
  potionUse: SheetUsePotion;
  /** In a campaign only its DM sets the potion counts; the others drink with Use. */
  potionCountsReadOnly: boolean;
  /** The steal button: the owner of a character in a campaign, and how to save pending edits first. */
  steal: { canUse: boolean; flush: () => Promise<boolean> };
  /** The Shop button: the character's campaign, for its owner (the same as steal's canUse). */
  shopCampaignId: number | null;
  onChange: (partial: Partial<CharacterData>) => void;
  onImmediate: (partial: Partial<CharacterData>) => void;
}

export function TopBand({
  characterId,
  name,
  data,
  xp,
  xpSpent,
  raceClassLocked,
  attributesLocked,
  abilitiesLocked,
  inCampaign,
  locksDmHeld,
  dmLock,
  worthinessReadOnly,
  voidAdjust,
  rest,
  longRestWaits,
  potionUse,
  potionCountsReadOnly,
  steal,
  shopCampaignId,
  onChange,
  onImmediate,
}: TopBandProps) {
  const { t, locale } = useT();
  // The bounds are game data (the rules block), edited in /system-admin.
  const rules = getRules();

  const showArcana = data.class ? CLASSES[data.class as CharacterClass]?.abilityType === "arcana" : false;
  const hasRaceAndClass = !!data.race && !!data.class;

  return (
    <div className="grid gap-[18px] py-[18px]">
      {/* portrait */}
      <div className="border border-border bg-bg-elevated p-[5px]">
        <AvatarEditor
          seed={data.avatarSeed || name}
          imageUrl={data.avatarImage || undefined}
          onSeedChange={(seed) => onImmediate({ avatarSeed: seed })}
          onImageChange={(url) => onImmediate({ avatarImage: url })}
          size={112}
        />
      </div>

      {/* vitals + counters */}
      <div className="flex flex-col gap-[18px]">
        <div className="flex flex-col gap-3.5">
          <Vital label={t("overview.hp")} cur={data.hp} max={data.maxHp} fill={hpFill(data.maxHp > 0 ? (data.hp / data.maxHp) * 100 : 0)} onChange={(v) => onImmediate({ hp: v })} />
          {showArcana && (
            <Vital label={t("overview.arcana")} cur={data.arcana} max={data.maxArcana} fill="var(--cs-arcana)" onChange={(v) => onImmediate({ arcana: v })} />
          )}
          <Vital label={t("overview.willpower")} cur={data.willpower} max={rules.willpower.max} fill="var(--cs-will)" onChange={(v) => onImmediate({ willpower: v })} />
          <VoidVital level={data.voidCorruption} dmAdjust={voidAdjust} bonuses={countedVoidBonuses(data)} />
          <TopBandRest data={data} rest={rest} longWaits={longRestWaits} />
          <TopBandSteal characterId={characterId} data={data} canUse={steal.canUse} flush={steal.flush} />
          <TopBandShop characterId={characterId} campaignId={shopCampaignId} data={data} canUse={steal.canUse} raceClassLocked={raceClassLocked} flush={steal.flush} />
        </div>
        <div className="grid grid-cols-2 border-t border-b border-[color:var(--cs-line-soft)]">
          <Counter label={t("overview.bleed")} value={data.bleed} max={rules.bleed.max} color={counterColor(data.bleed)} warn={t("overview.maxBleed")} onChange={(v) => onImmediate({ bleed: v })} />
          <Counter label={t("overview.weakened")} value={data.weakened} max={rules.weakened.max} color={counterColor(data.weakened)} warn={t("overview.maxWeakened")} onChange={(v) => onImmediate({ weakened: v })} />
          <Counter label={t("overview.gold")} value={data.gold} max={rules.gold.max} color="var(--color-accent-gold)" typed onChange={(v) => onImmediate({ gold: v })} />
          <Counter label={t("overview.silver")} value={data.silver} max={rules.gold.max} color="var(--cs-silver)" typed onChange={(v) => onImmediate({ silver: v })} />
          <Counter label={t("overview.copper")} value={data.copper} max={rules.gold.max} color="var(--cs-copper)" typed onChange={(v) => onImmediate({ copper: v })} />
          <FoodSelect label={t("overview.food")} value={data.food} values={rules.food.values} onChange={(v) => onImmediate({ food: v })} />
        </div>
        <TopBandPotions data={data} onChange={onImmediate} use={potionUse} countsReadOnly={potionCountsReadOnly} />
      </div>

      {/* stat box: AC / worthiness / XP + progression drawer */}
      <TopBandStatbox
        characterId={characterId}
        data={data}
        xp={xp}
        xpSpent={xpSpent}
        raceClassLocked={raceClassLocked}
        attributesLocked={attributesLocked}
        abilitiesLocked={abilitiesLocked}
        inCampaign={inCampaign}
        locksDmHeld={locksDmHeld}
        dmLock={dmLock}
        worthinessReadOnly={worthinessReadOnly}
        onChange={onChange}
      />

      {/* race / class eyebrow under the band echoes the identity line */}
      {hasRaceAndClass && (
        <div className="text-center text-[10px] uppercase tracking-[0.3em] text-text-faint" style={{ fontFamily: "var(--font-heading)" }}>
          {tRace(data.race as string, locale)} · {tClass(data.class as string, locale)}
        </div>
      )}
    </div>
  );
}
