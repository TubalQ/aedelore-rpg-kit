import { gameDataIfLoaded, getGameData, potionLabel } from "../../game-data/loader.js";
import { EQUIPMENT_TYPES } from "../equipment-input.js";
import { DM_FIELD, DM_WORDS_AS_WRITTEN, DM_WORDS_FRAMED, PLAYER_FIELD, playerText, playerTextInline, playerValue, type DmWords } from "../player-text.js";
import type { PotionEntry, RulesSubset, VoidStage, VoidStageTexts, WearSlot } from "../../game-data/types.js";
import type {
  EquippedWeapon,
  EquippedArmor,
  EquippedShield,
  SpellSlot,
  Relationship,
  QuestItem,
  DmEquipment,
  InventoryItem,
  WornItem,
} from "../../types.js";

/** The app's suffix on a DM copy (src/lib/stash/holdings.ts DM_COPY_SUFFIX). */
const DM_COPY_SUFFIX = " (DM)";
export function withoutDmCopySuffix(name: string): string {
  return name.endsWith(DM_COPY_SUFFIX) ? name.slice(0, -DM_COPY_SUFFIX.length) : name;
}
type EquipmentType = (typeof EQUIPMENT_TYPES)[number];

const MISC: EquipmentType = "misc";

/** The app reads a missing or unknown type as misc (DmEquipmentSchema). */
export function isMisc(eq: DmEquipment): boolean {
  return eq.type === MISC || !EQUIPMENT_TYPES.some((t) => t === eq.type);
}

/** The last piece with this stash id, as the app's lookup by id finds it. */
function lastWithStashId(dmEquip: readonly DmEquipment[], stashId: number): number {
  for (let i = dmEquip.length - 1; i >= 0; i--) if (dmEquip[i].stashId === stashId) return i;
  return -1;
}

/** The sort a misc item is worn as: its own if the system has it, else the
 *  last one. Mirrors resolveWearSlot in the app (src/lib/domain/wear-slots.ts). */
export function resolveWearSlot(wearSlots: readonly WearSlot[], wearSlot: unknown): WearSlot | undefined {
  return wearSlots.find((s) => s.name === wearSlot) ?? wearSlots[wearSlots.length - 1];
}

/**
 * For each worn reference, in put-on order, the index of the misc DM
 * equipment it wears, or -1 (nothing held, not misc, or a piece already
 * worn), the way the app's bonus calculation finds it
 * (src/lib/domain/bonus-calc.ts): by stash id, otherwise the first piece
 * with that name not yet taken.
 */
export function wornPieces(dmEquip: readonly DmEquipment[], worn: readonly WornItem[]): number[] {
  const taken = new Set<number>();
  return worn.map((w) => {
    const byId = w.stashId != null ? lastWithStashId(dmEquip, w.stashId) : -1;
    // Exact name first; otherwise the name without the " (DM)" copy suffix,
    // as the app's bonus-calc.ts does for older entries.
    const name = dmEquip.some((e) => e.name === w.name) ? w.name : withoutDmCopySuffix(w.name);
    const index = byId >= 0 ? byId : dmEquip.findIndex((e, i) => e.name === name && isMisc(e) && !taken.has(i));
    if (index < 0 || taken.has(index) || !isMisc(dmEquip[index])) return -1;
    taken.add(index);
    return index;
  });
}

/** What is worn per sort, in put-on order: "necklace 0/1, ring 2/2 (Ring A, Ring B), trinket 0/2". */
export function wornSummary(dmEquip: readonly DmEquipment[], worn: readonly WornItem[], wearSlots: readonly WearSlot[]): string {
  const names = new Map<string, string[]>();
  for (const index of wornPieces(dmEquip, worn)) {
    const slot = index >= 0 ? resolveWearSlot(wearSlots, dmEquip[index].wearSlot) : undefined;
    if (slot) names.set(slot.name, [...(names.get(slot.name) ?? []), dmEquip[index].name]);
  }
  return wearSlots
    .map((s) => {
      const on = names.get(s.name) ?? [];
      return `${s.name} ${on.length}/${s.limit}${on.length ? ` (${on.join(", ")})` : ""}`;
    })
    .join(", ");
}

function bonusText(b: unknown): string {
  if (typeof b === "string") return b.trim();
  if (!b || typeof b !== "object") return "";
  const { stat, value } = b as { stat?: unknown; value?: unknown };
  const n = Number(value);
  if (typeof stat !== "string" || !stat || !Number.isFinite(n) || n === 0) return "";
  return `${n > 0 ? "+" : ""}${n} ${stat}`;
}

/**
 * The DM equipment block: each piece with its bonuses, and for misc pieces
 * the sort and whether it is worn. Worn misc pieces count in the order they
 * were put on, up to the limit of their sort, the way the app's bonus
 * calculation does (src/lib/domain/bonus-calc.ts): a worn reference finds its
 * piece by stash id, otherwise the first piece with that name not yet taken.
 * `dmWords` writes the names: framed when a player's AI reads the sheet.
 */
export function renderDmEquipment(
  dmEquip: readonly DmEquipment[],
  worn: readonly WornItem[],
  wearSlots: readonly WearSlot[],
  dmWords: DmWords = DM_WORDS_AS_WRITTEN,
): string[] {
  const status = new Map<number, "counts" | "over">();
  const perSlot = new Map<string, number>();
  for (const index of wornPieces(dmEquip, worn)) {
    if (index < 0) continue;
    const slot = resolveWearSlot(wearSlots, dmEquip[index].wearSlot);
    if (!slot) continue;
    const count = perSlot.get(slot.name) ?? 0;
    perSlot.set(slot.name, count + 1);
    status.set(index, count < slot.limit ? "counts" : "over");
  }

  const lines = ["**DM Equipment:**"];
  dmEquip.forEach((eq, i) => {
    const tags: string[] = [];
    tags.push(isMisc(eq) ? MISC : String(eq.type));
    if (isMisc(eq)) {
      const slot = resolveWearSlot(wearSlots, eq.wearSlot);
      if (slot) tags.push(slot.name);
      const s = status.get(i);
      tags.push(s === "counts" ? "worn" : s === "over" ? `worn, over the ${slot?.name ?? ""} limit: no bonus` : "not worn");
    }
    const bonuses = (Array.isArray(eq.bonuses) ? eq.bonuses : []).map(bonusText).filter(Boolean);
    const stash = typeof eq.stashId === "number" ? ` [stash_id: ${eq.stashId}]` : "";
    lines.push(`- ${dmWords(DM_FIELD.dmEquipmentName, eq.name)}${stash}${tags.length ? ` (${tags.join(", ")})` : ""}${bonuses.length ? `: ${bonuses.join(", ")}` : ""}`);
  });

  if (dmEquip.some(isMisc) && wearSlots.length > 0) {
    const counts = wearSlots.map((s) => `${s.name} ${perSlot.get(s.name) ?? 0}/${s.limit}`).join(", ");
    lines.push(`**Worn:** ${counts}. A misc piece gives its bonuses only while worn, up to the limit of its sort, in the order it was put on.`);
  }
  return lines;
}

/** The app's largest stack (INVENTORY_LIMITS.quantity in src/lib/schemas/character.ts). */
const PACK_QUANTITY_MAX = 9999;

/** A stack's size as the app reads it (InventoryItemSchema): a whole number from 1 up, else 1. */
export function packQuantity(quantity: unknown): number {
  const n = Number(quantity);
  return Number.isInteger(n) && n >= 1 && n <= PACK_QUANTITY_MAX ? n : 1;
}

/** The app's pack row id (PACK_ROW_ID_PATTERN in src/lib/schemas/pack-row.ts). */
const PACK_ROW_ID = /^[0-9a-f]{12}$/;

/**
 * The player's own pack: what the owner carries besides the DM's quest items
 * and equipment. Name and description are the player's words, framed. Each
 * row shows its row_id, what hand_over, steal and shop name it by, and
 * whether it is a free pick or starting gear. A row without a name is left
 * out, as the app drops it.
 */
export function renderOwnPack(inventory: unknown): string[] {
  const rows = (Array.isArray(inventory) ? inventory : []).filter(
    (r): r is InventoryItem => !!r && typeof r === "object" && typeof (r as InventoryItem).name === "string" && (r as InventoryItem).name.trim() !== "",
  );
  if (rows.length === 0) return [];
  return [
    "**Own pack:**",
    ...rows.map((r) => {
      const description = typeof r.description === "string" && r.description.trim() ? `: ${playerTextInline("inventory.description", r.description.trim())}` : "";
      const id = typeof r.id === "string" && PACK_ROW_ID.test(r.id) ? ` [row_id: ${r.id}]` : "";
      const flags = `${r.free === true ? " (free pick: cannot be given, stolen or sold)" : ""}${r.starting === true ? " (starting gear)" : ""}`;
      return `- ${playerTextInline("inventory.name", r.name.trim())} x${packQuantity(r.quantity)}${id}${flags}${description}`;
    }),
  ];
}

/**
 * The potions line: each potion the class carries and any other the
 * character holds some of, as "name count/max" (the app's sheetPotions). A
 * count under an id the game no longer lists shows by its id.
 */
export function renderPotions(cls: unknown, counts: unknown, potions: readonly PotionEntry[]): string[] {
  const held: Record<string, number> = {};
  if (counts && typeof counts === "object" && !Array.isArray(counts)) {
    for (const [id, n] of Object.entries(counts)) if (typeof n === "number" && Number.isFinite(n)) held[id] = n;
  }
  const className = typeof cls === "string" ? cls : "";
  const forClass = (p: PotionEntry): boolean => p.onlyClasses.length === 0 || (!!className && p.onlyClasses.includes(className));
  const known = new Set(potions.map((p) => p.id));
  const listed = potions.filter((p) => forClass(p) || (held[p.id] ?? 0) > 0).map((p) => `${potionLabel(p)} ${held[p.id] ?? 0}${p.max > 0 ? `/${p.max}` : ""}`);
  const unknown = Object.entries(held).filter(([id, n]) => !known.has(id) && n > 0).map(([id, n]) => `${id} ${n}`);
  const all = [...listed, ...unknown];
  return all.length ? [`**Potions:** ${all.join(", ")}`] : [];
}

/** The game data the sheet reads besides the wear slots and the Void stages. */
export interface SheetPlay {
  potions: readonly PotionEntry[];
  rules: RulesSubset;
}

const NO_RULES: RulesSubset = { rest: { dmReleasesLong: false, shortNote: "", longNote: "" }, steal: { bagOpenMinutes: null } };

function sheetPlay(): SheetPlay {
  const data = gameDataIfLoaded();
  return { potions: data?.potions ?? [], rules: data?.rules ?? NO_RULES };
}

/**
 * Whether the DM has released the long rest: shown when the rules make a long
 * rest wait for the DM and the character is in a campaign, but not to the DM
 * of that campaign (their own sheet of a player).
 */
export function renderLongRest(char: Record<string, unknown>, rules: RulesSubset): string[] {
  const campaignId = char.campaignId;
  if (!rules.rest.dmReleasesLong || typeof campaignId !== "number" || char.viewerRunsCampaign === true) return [];
  const d = (char.data ?? {}) as Record<string, unknown>;
  return [
    d.longRestReleasedIn === campaignId
      ? "**Long rest:** released by the DM (rest action long)."
      : "**Long rest:** waiting for the DM to release it; a short rest needs no release.",
  ];
}

/** A stored step inside the meter, as the app reads it (src/lib/domain/void-corruption.ts). */
export function voidStep(level: unknown, stages: readonly VoidStage[]): number {
  const n = Number(level);
  if (!Number.isInteger(n) || n < 0) return 0;
  return Math.min(n, stages.length);
}

/**
 * The stat bonuses a step gives, as the app counts them into the stats
 * (voidBonusesAt in src/lib/domain/void-corruption.ts): step n has the bonuses
 * of stages 1 to n.
 */
export function voidBonusesAt(level: unknown, stages: readonly VoidStage[]): string[] {
  return stages.slice(0, voidStep(level, stages)).flatMap((s) => s.bonuses ?? []);
}

/** A stage's boon, Void ability and price, as one line. */
function stageTerms(s: VoidStage): string {
  return [
    s.boon && `Boon: ${s.boon}`,
    `Void ability: ${s.abilityName ? `${s.abilityName}: ` : ""}${s.ability || "-"}`,
    s.price && `Price: ${s.price}`,
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * The Void corruption line of the sheet: the step, the stage, its boon, Void
 * ability and price, and from the stage where the DM takes over, that the DM
 * plays the character. Nothing when the system has no stages.
 */
export function renderVoidCorruption(level: unknown, stages: readonly VoidStage[]): string[] {
  if (stages.length === 0) return [];
  const step = voidStep(level, stages);
  const head = `**Void corruption:** ${step}/${stages.length}`;
  if (step === 0) return [`${head} (no stage)`];
  const stage = stages[step - 1];
  const name = stage.labelEn?.trim() || stage.name;
  const lines = [`${head}, ${name}. ${stageTerms(stage)}`];
  const bonuses = voidBonusesAt(step, stages);
  if (bonuses.length > 0) {
    lines.push(`**Void stat bonuses** (stages 1 to ${step}, already counted into the stats on the app's sheet; the attribute and skill values below are the points spent): ${bonuses.join(", ")}`);
  }
  if (stages.slice(0, step).some((s) => s.gmTakesOver)) {
    lines.push("**The DM has taken over this character:** the DM makes its choices; the player no longer does.");
  }
  return lines;
}

/** The words of renderVoidStages in each language a wiki page is read in. */
const VOID_STAGE_TEXT = {
  en: {
    title: "Void corruption",
    none: "This game system has no Void corruption stages: there is no meter.",
    intro: (n: number) =>
      `A meter on the character sheet from 0 (no stage) to ${n}, one step per stage. Only the campaign's DM changes it (update_character with void_corruption), and releases it back to 0 from any stage (update_character with release_void_corruption). Each stage lists what it gives (boon, stat bonuses, Void ability) and what it costs (price); the stat bonuses add up, so step n has those of stages 1 to n, and the app counts them into the stats. The owner and the DM see the step; the other players do not.`,
    takesOver: " (the DM takes over the character)",
    boon: "Boon",
    bonuses: "Stat bonuses (counted into the stats from this step on)",
    ability: "Void ability",
    price: "Price",
  },
  sv: {
    title: "Void-korruption",
    none: "Spelsystemet har inga stadier av Void-korruption: det finns ingen mätare.",
    intro: (n: number) =>
      `En mätare på rollformuläret från 0 (inget stadium) till ${n}, ett steg per stadium. Bara kampanjens spelledare ändrar den (update_character med void_corruption) och häver den till 0 från vilket stadium som helst (update_character med release_void_corruption). Varje stadium visar vad det ger (gåva, bonusar, Void-förmåga) och vad det kostar (pris); bonusarna läggs ihop, så steg n har dem från stadium 1 till n, och appen räknar in dem i värdena. Ägaren och spelledaren ser steget; de andra spelarna gör det inte.`,
    takesOver: " (spelledaren tar över rollpersonen)",
    boon: "Gåva",
    bonuses: "Bonusar (räknas in i värdena från det här steget)",
    ability: "Void-förmåga",
    price: "Pris",
  },
} as const;

/**
 * The stages for get_game_data(void_corruption) and a wiki page's void-stages
 * table: what each step means, in order. In Swedish each stage's Swedish texts
 * are used where it has them (the English text where not), as the app shows them;
 * any other language reads its own from `texts`, found by the English text, and
 * the English ones where it has none.
 */
export function renderVoidStages(stages: readonly VoidStage[], lang: string = "en", texts: VoidStageTexts = {}): string {
  const words = lang === "sv" ? VOID_STAGE_TEXT.sv : VOID_STAGE_TEXT.en;
  if (stages.length === 0) return `# ${words.title}\n\n${words.none}`;
  const sv = lang === "sv";
  const own = Object.hasOwn(texts, lang) ? texts[lang] : {};
  const pick = (base: string, swedish: string | undefined): string => {
    if (sv) return swedish?.trim() ? swedish : base;
    return Object.hasOwn(own, base) ? own[base] : base;
  };
  const out = [`# ${words.title}`, "", words.intro(stages.length)];
  stages.forEach((s, i) => {
    const label = pick(s.labelEn?.trim() || s.name, s.labelSv?.trim());
    out.push("", `## ${i + 1}. ${label}${s.gmTakesOver ? words.takesOver : ""}`);
    const description = pick(s.description, s.descriptionSv);
    if (description) out.push(description);
    const boon = pick(s.boon, s.boonSv);
    const abilityName = pick(s.abilityName, s.abilityNameSv);
    const ability = pick(s.ability, s.abilitySv);
    const price = pick(s.price, s.priceSv);
    out.push(
      ...[
        boon && `${words.boon}: ${boon}`,
        s.bonuses?.length && `${words.bonuses}: ${s.bonuses.join(", ")}`,
        `${words.ability}: ${abilityName ? `${abilityName}: ` : ""}${ability || "-"}`,
        price && `${words.price}: ${price}`,
      ].filter((line): line is string => typeof line === "string" && line !== ""),
    );
  });
  return out.join("\n");
}

// The sheet's Willpower/Weakened caps are fixed game constants. The stored
// maxWillpower/maxWeakened fields are not read anywhere (v1 characters hold
// 3 and 6, newer ones 0); the caps move into the game data with the rules block.
const WILLPOWER_MAX = 3;
const WEAKENED_MAX = 6;

/**
 * "ATK:+1 DMG:1d6 RNG:1 BRK:0": a weapon's values that are filled in. An empty
 * one is left out instead of leaving "DMG:" or "ATK:?" behind. A bonus stored
 * without a sign is written with one ("2" as "+2"), as the app writes it.
 */
export function weaponStats(w: Partial<Pick<EquippedWeapon, "bonus" | "damage" | "range" | "break">>): string {
  const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
  const atk = str(w.bonus);
  const brk = Number(w.break);
  return [
    atk && `ATK:${/^\d/.test(atk) ? `+${atk}` : atk}`,
    str(w.damage) && `DMG:${str(w.damage)}`,
    str(w.range) && `RNG:${str(w.range)}`,
    w.break !== undefined && w.break !== null && Number.isFinite(brk) && `BRK:${brk}`,
  ]
    .filter(Boolean)
    .join(" ");
}

const lock = (locked: unknown): string => (locked ? "LOCKED" : "unlocked");
const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Live armor body parts in game-data order (head, shoulders, ...). */
export function bodyParts(): string[] {
  return getGameData().armor.bodyParts ?? [];
}

/**
 * One readable character sheet for both the player (get_my_character) and the
 * DM (get_character_build), so the two views can never drift apart.
 */
export function renderCharacterSheet(
  char: Record<string, unknown>,
  wearSlots: readonly WearSlot[] = getGameData().armor.wearSlots ?? [],
  voidStages: readonly VoidStage[] = getGameData().voidCorruption?.stages ?? [],
  play: SheetPlay = sheetPlay(),
): string {
  const d = (char.data ?? {}) as Record<string, unknown>;
  const lines: string[] = [];
  // Quest items, DM equipment and the campaign are the DM's words. Framed
  // for a player's AI; the app's viewerIsDm marks the DM's own view, which
  // shows them as they are.
  const dmWords = char.viewerIsDm === true ? DM_WORDS_AS_WRITTEN : DM_WORDS_FRAMED;

  // Name, race, class, religion and gear names are the player's words.
  lines.push(`# ${playerValue(PLAYER_FIELD.characterName, char.name, "Unnamed")} (ID: ${char.id})`);
  let identity = `**Race:** ${playerValue(PLAYER_FIELD.race, d.race, "Not set")} | **Class:** ${playerValue(PLAYER_FIELD.class, d.class, "Not set")}`;
  if (d.religion) identity += ` | **Religion:** ${playerValue(PLAYER_FIELD.religion, d.religion)}`;
  lines.push(identity, "");
  lines.push(
    `**Locks:** Race/Class: ${lock(char.raceClassLocked)} | Attributes: ${lock(char.attributesLocked)} | Abilities: ${lock(char.abilitiesLocked)}`,
  );
  lines.push(`**XP:** ${char.xp ?? 0} (spent ${char.xpSpent ?? 0})`, "");
  lines.push(
    `**HP:** ${d.hp ?? 0}/${d.maxHp ?? 0} | **Arcana:** ${d.arcana ?? 0}/${d.maxArcana ?? 0} | **Willpower:** ${d.willpower ?? 0}/${WILLPOWER_MAX} | **Worthiness:** ${d.worthiness ?? 0} | **Bleed:** ${d.bleed ?? 0} | **Weakened:** ${d.weakened ?? 0}/${WEAKENED_MAX}`,
  );
  lines.push(...renderVoidCorruption(d.voidCorruption, voidStages));

  const attrs = (d.attributes ?? {}) as Record<string, number>;
  if (Object.keys(attrs).length > 0) {
    lines.push("", `**Attributes:** ${Object.entries(attrs).map(([k, v]) => `${k}:${v}`).join(" ")}`);
  }
  const skills = (d.skills ?? {}) as Record<string, number>;
  const usedSkills = Object.entries(skills).filter(([, v]) => v > 0);
  if (usedSkills.length > 0) {
    lines.push(`**Skills:** ${usedSkills.map(([k, v]) => `${k}:${v}`).join(" ")}`);
  }

  const weapons = (d.equippedWeapons ?? []) as EquippedWeapon[];
  weapons.forEach((w, i) =>
    lines.push(
      `**Weapon ${i + 1}:** ${playerValue(PLAYER_FIELD.weapon, w.name, "?")}${weaponStats(w) ? ` (${weaponStats(w)})` : ""}`,
    ),
  );
  for (const a of (d.equippedArmor ?? []) as EquippedArmor[]) {
    lines.push(
      `**Armor (${capitalize(a.bodypart)}):** ${playerValue(PLAYER_FIELD.armor, a.name, "?")} (HP:${a.hp}/${a.maxHp} AC:${a.ac}${a.disadvantage ? ` Disadv:${a.disadvantage}` : ""})`,
    );
  }
  const shield = d.equippedShield as EquippedShield | null | undefined;
  if (shield) {
    lines.push(
      `**Shield:** ${playerValue(PLAYER_FIELD.shield, shield.name, "?")} (HP:${shield.hp}/${shield.maxHp} AC:${shield.ac}${shield.disadvantage ? ` Disadv:${shield.disadvantage}` : ""})`,
    );
  }
  ((d.spells ?? []) as SpellSlot[]).forEach((s, i) =>
    lines.push(`**Ability ${i + 1}:** ${playerValue(PLAYER_FIELD.ability, s.name, "?")}${s.selected ? "" : " (unselected)"}`),
  );

  lines.push("", `**Gold:** ${d.gold ?? 0} | **Silver:** ${d.silver ?? 0} | **Copper:** ${d.copper ?? 0} | **Food:** ${d.food ?? 0}`);
  lines.push(...renderPotions(d.class, d.potions, play.potions));
  lines.push(...renderLongRest(char, play.rules));

  const rels = ((d.relationships ?? []) as Relationship[]).filter((r) => !r.archived);
  if (rels.length > 0) {
    lines.push("", "**Relationships:**");
    for (const r of rels) {
      // All three are the player's words.
      const relation = r.relation ? ` (${playerTextInline("relationship.relation", r.relation)})` : "";
      const notes = r.notes ? `: ${playerTextInline("relationship.notes", r.notes)}` : "";
      lines.push(`- ${playerTextInline("relationship.name", r.name)}${relation}${notes}`);
    }
  }
  const questItems = (d.questItems ?? []) as QuestItem[];
  if (questItems.length > 0) {
    lines.push("", "**Quest Items:**");
    for (const item of questItems) {
      lines.push(
        `- ${dmWords(DM_FIELD.questItemName, item.name)}${typeof item.stashId === "number" ? ` [stash_id: ${item.stashId}]` : ""}${item.description ? `: ${dmWords(DM_FIELD.questItemDescription, item.description)}` : ""}${item.sessionName ? ` (${dmWords(DM_FIELD.sessionTitle, item.sessionName)})` : ""}`,
      );
    }
  }
  const dmEquip = (Array.isArray(d.dmEquipment) ? d.dmEquipment : []) as DmEquipment[];
  if (dmEquip.length > 0) {
    const worn = (Array.isArray(d.wornItems) ? d.wornItems : []) as WornItem[];
    lines.push("", ...renderDmEquipment(dmEquip, worn, wearSlots, dmWords));
  }
  const pack = renderOwnPack(d.inventory);
  if (pack.length > 0) lines.push("", ...pack);
  if (typeof d.background === "string" && d.background.trim()) {
    lines.push("", "**Background / notes:**", playerText("background", d.background.trim()));
  }

  const campaign = char.campaign as Record<string, unknown> | undefined;
  if (campaign) {
    lines.push(
      "",
      `**Campaign:** ${dmWords(DM_FIELD.campaignName, campaign.name)}${campaign.id ? ` (campaign_id: ${campaign.id})` : ""}${campaign.dmName ? ` (DM: ${dmWords(DM_FIELD.dmName, campaign.dmName)})` : ""}`,
    );
  } else if (char.campaignId) {
    lines.push("", `**Campaign ID:** ${char.campaignId}`);
  }

  return lines.join("\n");
}
