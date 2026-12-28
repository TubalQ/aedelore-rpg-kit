import { describe, expect, it } from "vitest";
import { translate } from "@/lib/i18n";
import { newEnemy } from "@/lib/schemas/session";
import type { Creature, CreaturesDefinition } from "@/lib/schemas/system-data";
import type { StashEnemy } from "@/lib/schemas/stash";
import {
  changedSources,
  creatureCopyLocale,
  creatureRevision,
  creatureSource,
  creatureToEnemyTemplate,
  enemiesFromCreature,
  enemyFromTemplate,
  enemyToTemplate,
  nextEnemyNames,
  templateChanged,
  updateFromTemplate,
  type EnemyTextContext,
  enemyText,
} from "./enemy-template";

const template: StashEnemy = {
  name: "Gate Sentry",
  maxHp: 12,
  role: "Warrior",
  disposition: "hostile",
  armor: "Chain",
  weapon: "Halberd",
  atkBonus: "+3",
  dmg: "1d10",
  notes: "",
};

const named = (...names: string[]) => names.map((name) => newEnemy({ name }));

describe("numbering copies of a template", () => {
  it("numbers several new copies from 1, with full HP, fighting and the template remembered", () => {
    const copies = enemyFromTemplate(template, { count: 3, existing: [], source: { templateId: 7, templateAt: "2026-11-27T10:00:00.000Z" } });
    expect(copies.map((c) => c.name)).toEqual(["Gate Sentry 1", "Gate Sentry 2", "Gate Sentry 3"]);
    for (const c of copies) {
      expect(c).toMatchObject({ hp: 12, maxHp: 12, status: "fighting", templateId: 7, templateAt: "2026-11-27T10:00:00.000Z", weapon: "Halberd" });
      expect(c.creature).toBeUndefined();
    }
  });

  it("gives a lone copy no number", () => {
    expect(nextEnemyNames("Gate Sentry", 1, [])).toEqual(["Gate Sentry"]);
  });

  it("continues after the numbers already in the encounter", () => {
    expect(nextEnemyNames("Gate Sentry", 2, named("Gate Sentry 1", "Gate Sentry 2", "Bandit"))).toEqual(["Gate Sentry 3", "Gate Sentry 4"]);
  });

  it("keeps an unnumbered enemy as it is and goes on with 2", () => {
    expect(nextEnemyNames("Gate Sentry", 2, named("Gate Sentry"))).toEqual(["Gate Sentry 2", "Gate Sentry 3"]);
    expect(nextEnemyNames("Gate Sentry", 1, named("gate sentry"))).toEqual(["Gate Sentry 2"]);
  });

  it("counts unnumbered and numbered enemies of the name together", () => {
    expect(nextEnemyNames("Guard", 1, named("Guard", "Guard"))).toEqual(["Guard 3"]);
    expect(nextEnemyNames("Guard", 1, named("Guard", "Guard 5"))).toEqual(["Guard 6"]);
    expect(nextEnemyNames("Guard", 1, named("Guard 1", "Guard 1", "Guard 1"))).toEqual(["Guard 4"]);
  });

  it("does not count a longer name that only starts the same", () => {
    expect(nextEnemyNames("Guard", 2, named("Guard Captain", "Guardian 2"))).toEqual(["Guard 1", "Guard 2"]);
  });
});

describe("save as template", () => {
  it("takes the fields without HP, status and source, and drops a copy's number", () => {
    const enemy = newEnemy({ ...template, name: "Gate Sentry 2", hp: 3, status: "fled", templateId: 4 });
    expect(enemyToTemplate(enemy)).toEqual(template);
  });

  it("gives nothing for an enemy without a name", () => {
    expect(enemyToTemplate(newEnemy({ name: "  " }))).toBeNull();
  });
});

const tiers: CreaturesDefinition["tiers"] = [
  { id: "dangerous", labelSv: "Farlig", labelEn: "Dangerous", hp: { min: 30, max: 45 }, armorHp: null, atk: 4, damage: null, dodge: 3, parry: 5, toughness: 3 },
  { id: "unbound", labelSv: "Gränslös", labelEn: "Unbound", hp: null, armorHp: null, atk: null, damage: null, dodge: null, parry: null, toughness: null },
  { id: "pack", labelSv: "Flock", labelEn: "Pack", hp: null, armorHp: null, atk: null, damage: null, dodge: null, parry: null, toughness: null },
];
const morales: CreaturesDefinition["morales"] = [{ id: "steady", labelSv: "Stadig", labelEn: "Steady" }];
const data = { tiers, morales, swarmSize: 5 };

const hound: Creature = {
  slug: "ash-hound",
  name: "Ash Hound",
  tier: "dangerous",
  swarmTier: "pack",
  hp: 34,
  armor: null,
  attacks: [
    { name: "Bite", atk: 4, damage: "1d8+2", range: null, note: null },
    { name: "Ember spit", atk: 3, damage: "1d6", range: 6, note: "sets fire" },
  ],
  reactions: { dodge: 3, parry: 2, toughness: 4, block: null },
  traits: ["Keen nose"],
  morale: "steady",
  victory: null,
};

const en = { t: (k: Parameters<typeof translate>[0], v?: Record<string, string | number>) => translate(k, "en", v), locale: "en" as const };
const sv = { t: (k: Parameters<typeof translate>[0], v?: Record<string, string | number>) => translate(k, "sv", v), locale: "sv" as const };

describe("a bestiary creature as a template", () => {
  it("fills role from the tier in the reader's language and the first attack, the rest in the notes", () => {
    const tpl = creatureToEnemyTemplate(hound, data, en);
    expect(tpl).toMatchObject({ name: "Ash Hound", maxHp: 34, role: "Dangerous", disposition: "", armor: "", weapon: "Bite", atkBonus: "+4", dmg: "1d8+2" });
    expect(tpl.notes).toContain("Ember spit: ATK +3, DMG 1d6, range 6 (sets fire)");
    expect(tpl.notes).toContain("Reactions: Dodge +3, Parry +2, Toughness +4, Block no shield");
    expect(tpl.notes).toContain("Morale: Steady");
    expect(tpl.notes).toContain("Traits: Keen nose");
    expect(creatureToEnemyTemplate(hound, data, sv).role).toBe("Farlig");
  });

  it("writes the labels of the other attacks and the armor in the reader's language", () => {
    const armored = { ...hound, armor: { name: "Scales", hp: 8 } };
    const tpl = creatureToEnemyTemplate(armored, data, sv);
    const atk = translate("sessionCard.encounter.enemyAtk", "sv");
    const dmg = translate("sessionCard.encounter.enemyDmg", "sv");
    expect(dmg).not.toBe(translate("sessionCard.encounter.enemyDmg", "en"));
    expect(tpl.notes).toContain(`Ember spit: ${atk} +3, ${dmg} 1d6, ${translate("creature.range", "sv", { n: 6 })} (sets fire)`);
    expect(tpl.armor).toBe(`Scales (8 ${translate("creature.hp", "sv")})`);
  });

  it("writes armor with its HP", () => {
    const armored = { ...hound, armor: { name: "Scales", hp: 8 }, reactions: { ...hound.reactions, block: 2 } };
    const tpl = creatureToEnemyTemplate(armored, data, en);
    expect(tpl.armor).toBe("Scales (8 HP)");
    expect(tpl.notes).toContain("Block +2");
  });

  it("gives a creature without an HP cap max HP 0 and its victory condition in the notes", () => {
    const titan = { ...hound, tier: "unbound", hp: null, attacks: [], victory: "Break the three seals" };
    const tpl = creatureToEnemyTemplate(titan, data, en);
    expect(tpl.maxHp).toBe(0);
    expect(tpl.weapon).toBe("");
    expect(tpl.atkBonus).toBe("");
    expect(tpl.notes).toContain("HP: No HP cap");
    expect(tpl.notes).toContain("Victory: Break the three seals");
  });

  it("adds a line about the swarm tier from the swarm size, and leaves the values alone", () => {
    expect(creatureToEnemyTemplate(hound, data, en, { count: 4 }).notes).not.toContain("Swarm");
    const swarm = creatureToEnemyTemplate(hound, data, en, { count: 5 });
    expect(swarm.notes).toContain("Swarm (5 or more): Pack");
    expect(swarm.maxHp).toBe(34);
    expect(creatureToEnemyTemplate({ ...hound, swarmTier: null }, data, en, { count: 9 }).notes).not.toContain("Swarm");
  });
});

describe("a template that changed", () => {
  const copiedAt = "2026-11-27T10:00:00.000Z";
  const copy = enemyFromTemplate(template, { count: 2, existing: [], source: { templateId: 7, templateAt: copiedAt } });

  it("asks when the template changed after the copy and says something else", () => {
    expect(templateChanged(copy[0], { ...template, maxHp: 20 }, "2026-11-27T11:00:00.000Z")).toBe(true);
  });

  it("does not ask when the fields are the same, the number aside", () => {
    expect(templateChanged(copy[1], template, "2026-11-27T11:00:00.000Z")).toBe(false);
  });

  it("does not ask for a change from before the copy, nor without a time of change", () => {
    expect(templateChanged(copy[0], { ...template, maxHp: 20 }, "2026-11-27T09:00:00.000Z")).toBe(false);
    expect(templateChanged(copy[0], { ...template, maxHp: 20 }, null)).toBe(false);
  });

  it("updates every copy: new fields, the number kept, full HP and the new time", () => {
    const fight = [...copy.map((c) => ({ ...c, hp: 1 })), newEnemy({ name: "Bandit", maxHp: 5, hp: 5 })];
    const next = { ...template, name: "Iron Sentry", maxHp: 20 };
    const updated = updateFromTemplate(fight, (e) => e.templateId === 7, next, { templateAt: "2026-11-27T11:00:00.000Z" });
    expect(updated.map((e) => e.name)).toEqual(["Iron Sentry 1", "Iron Sentry 2", "Bandit"]);
    expect(updated[0]).toMatchObject({ hp: 20, maxHp: 20, templateId: 7, templateAt: "2026-11-27T11:00:00.000Z" });
    expect(updated[2]).toEqual(fight[2]);
  });
});

describe("the sources that changed in an encounter", () => {
  const at = "2026-11-27T10:00:00.000Z";
  const later = "2026-11-27T12:00:00.000Z";
  const fromStash = enemyFromTemplate(template, { count: 2, existing: [], source: { templateId: 7, templateAt: at } });
  const fromBestiary = enemiesFromCreature(hound, data, en, { count: 2, existing: fromStash, at });
  const fight = [...fromStash, ...fromBestiary, newEnemy({ name: "Bandit" })];
  /** A bestiary saved at `later`, the creatures in it as they are given, read in `text`'s language. */
  const bestiaryOf = (creatures: Creature[], text: EnemyTextContext = en) => ({
    template: () => null,
    creature: (slug: string, n: number) => {
      const c = creatures.find((x) => x.slug === slug);
      return c ? { data: creatureToEnemyTemplate(c, data, text, { count: n }), rev: creatureRevision(c) } : null;
    },
    creaturesAt: later,
  });

  it("asks once per changed template or creature, with the number of copies", () => {
    const ember = { ...hound, name: "Ember Hound" };
    const changed = changedSources(fight, {
      ...bestiaryOf([ember]),
      template: (id) => (id === 7 ? { data: { ...template, maxHp: 30 }, updatedAt: later } : null),
    });
    expect(changed.map((c) => [c.name, c.count])).toEqual([["Gate Sentry", 2], ["Ember Hound", 2]]);
    // A stash template's texts are the DM's, in no dictionary's language.
    expect(changed[0].locales).toEqual([]);
    const updated = updateFromTemplate(fight, changed[1].isCopy, changed[1].template, changed[1].stamp);
    expect(updated.map((e) => e.name)).toEqual(["Gate Sentry 1", "Gate Sentry 2", "Ember Hound 1", "Ember Hound 2", "Bandit"]);
    expect(updated[2]).toMatchObject({ creatureRev: creatureRevision(ember), templateAt: later });
    expect(changedSources(updated, bestiaryOf([ember])).map((c) => c.key)).toEqual([]);
  });

  it("asks nothing for a deleted template or creature, or an unchanged creature", () => {
    expect(changedSources(fight, bestiaryOf([hound]))).toEqual([]);
    expect(changedSources(fight, bestiaryOf([]))).toEqual([]);
  });

  it("asks nothing for an unchanged creature when another creature changed, the copy was edited or the language is another", () => {
    const edited = fight.map((e) => (e.creature ? { ...e, notes: "Guards the ford", weapon: "Claws" } : e));
    expect(changedSources(edited, bestiaryOf([hound, { ...hound, slug: "ember-hound", hp: 50 }]))).toEqual([]);
    expect(changedSources(fight, bestiaryOf([hound], sv))).toEqual([]);
  });

  it("asks for an edited copy when its creature changed, and the update overwrites it", () => {
    const edited = fight.map((e) => (e.creature ? { ...e, notes: "Guards the ford" } : e));
    const tougher = { ...hound, reactions: { ...hound.reactions, toughness: 6 } };
    const [changed] = changedSources(edited, bestiaryOf([tougher]));
    expect(changed).toMatchObject({ key: "cash-hound", count: 2 });
    expect(updateFromTemplate(edited, changed.isCopy, changed.template, changed.stamp)[2].notes).toContain("Toughness +6");
  });

  it("asks nothing for a bestiary copy without a revision", () => {
    const old = fight.map((e) => (e.creature ? { ...e, creatureRev: undefined } : e));
    expect(changedSources(old, bestiaryOf([{ ...hound, hp: 50 }]))).toEqual([]);
  });

  it("copies a creature with its slug, its revision and the bestiary's time", () => {
    expect(fromBestiary[0]).toMatchObject({ name: "Ash Hound 1", creature: "ash-hound", creatureRev: creatureRevision(hound), templateAt: at, hp: 34 });
    expect(fromBestiary[0].templateId).toBeUndefined();
  });
});

describe("a creature's revision", () => {
  it("follows its stat row and nothing else", () => {
    const rev = creatureRevision(hound);
    expect(creatureRevision({ ...hound })).toBe(rev);
    expect(creatureRevision({ ...hound, slug: "other" })).toBe(rev);
    expect(creatureRevision({ ...hound, hp: 35 })).not.toBe(rev);
    expect(creatureRevision({ ...hound, attacks: [hound.attacks[0]] })).not.toBe(rev);
    expect(creatureRevision({ ...hound, traits: ["Keen nose", "Fast"] })).not.toBe(rev);
  });
});

describe("a creature with Swedish texts", () => {
  const varg: Creature = {
    ...hound,
    nameSv: "Askhund",
    armor: { name: "Scales", nameSv: "Fjäll", hp: 8 },
    attacks: [{ ...hound.attacks[0], nameSv: "Bett" }, { ...hound.attacks[1], nameSv: "Glödspott", noteSv: "tänder eld" }],
    traitsSv: ["Skarp näsa"],
  };
  const at = "2026-11-27T10:00:00.000Z";

  it("makes a Swedish copy from the Swedish texts and an English one from the English", () => {
    const tpl = creatureToEnemyTemplate(varg, data, sv);
    expect(tpl).toMatchObject({ name: "Askhund", weapon: "Bett", armor: `Fjäll (8 ${translate("creature.hp", "sv")})` });
    expect(tpl.notes).toContain("Glödspott:");
    expect(tpl.notes).toContain("(tänder eld)");
    expect(tpl.notes).toContain("Skarp näsa");
    expect(creatureToEnemyTemplate(varg, data, en)).toEqual(creatureToEnemyTemplate({ ...hound, armor: { name: "Scales", hp: 8 } }, data, en));
  });

  it("keeps its revision: the Swedish texts are not part of it", () => {
    expect(creatureRevision(varg)).toBe(creatureRevision({ ...hound, armor: { name: "Scales", hp: 8 } }));
  });

  it("numbers copies by the creature, whatever language they were added in", () => {
    const wolves = enemiesFromCreature(varg, data, en, { count: 2, existing: [], at });
    const vargar = enemiesFromCreature(varg, data, sv, { count: 2, existing: wolves, at });
    expect([...wolves, ...vargar].map((e) => e.name)).toEqual(["Ash Hound 1", "Ash Hound 2", "Askhund 3", "Askhund 4"]);
    // Another creature or a stash template with a name of its own does not count.
    const other = enemyFromTemplate(template, { count: 1, existing: [...wolves, ...vargar], source: { templateId: 7, templateAt: at } });
    expect(other.map((e) => e.name)).toEqual(["Gate Sentry"]);
  });

  it("reads a copy's language from its name: the Swedish name is Swedish, every other name English", () => {
    expect(creatureCopyLocale(varg, "Askhund 3", {})).toBe("sv");
    expect(creatureCopyLocale(varg, "Askhund", {})).toBe("sv");
    expect(creatureCopyLocale(varg, "ash hound 2", {})).toBe("en");
    expect(creatureCopyLocale(varg, "Big Bad Dog", {})).toBe("en");
    expect(creatureCopyLocale(hound, "Ash Hound 1", {})).toBe("en");
    expect(creatureCopyLocale({ ...varg, nameSv: "Ash Hound" }, "Ash Hound 1", {})).toBe("en");
  });

  it("reads and fills a copy in a further language, by the creature's name in it", () => {
    const texts = { es: { [varg.name]: "Sabueso" } };
    expect(creatureCopyLocale(varg, "Sabueso 2", { texts })).toBe("es");
    expect(creatureCopyLocale(varg, "Sabueso 2", {})).toBe("en");
    expect(creatureCopyLocale(varg, varg.name, { texts })).toBe("en");
    const [copy] = enemiesFromCreature(varg, { ...data, texts }, enemyText("es"), { count: 1, existing: [], at });
    expect(copy.name).toBe("Sabueso");
  });

  it("updates an English copy from the English template whoever updates it", () => {
    // hound has no Swedish name: its copies are English even when a DM using Swedish updates them.
    const houndSv = { ...hound, traitsSv: ["Biter"] };
    const copies = enemiesFromCreature(houndSv, data, en, { count: 2, existing: [], at });
    const renamed = [{ ...copies[0], name: "Big Bad Dog" }, copies[1]];
    const source = creatureSource(houndSv, data, "sv", 2);
    const english = creatureSource(houndSv, data, "en", 2).data;
    expect(source.data).not.toEqual(english);
    for (const copy of renamed) {
      expect(source.templateFor(copy)).toEqual(english);
    }
  });

  it("updates each copy in its own language, numbers kept, without duplicate names", () => {
    const wolves = enemiesFromCreature(hound, data, en, { count: 2, existing: [], at });
    const vargar = enemiesFromCreature(varg, data, sv, { count: 2, existing: wolves, at });
    const fight = [...wolves, ...vargar];
    const tougher = { ...varg, reactions: { ...varg.reactions, toughness: 6 } };
    const [changed] = changedSources(fight, {
      template: () => null,
      creature: (slug, n) => (slug === tougher.slug ? creatureSource(tougher, data, "sv", n) : null),
      creaturesAt: "2026-11-27T12:00:00.000Z",
    });
    expect(changed.name).toBe("Askhund");
    // The languages whose dictionaries the browser needs before the update.
    expect(changed.locales.toSorted()).toEqual(["en", "sv"]);
    const updated = updateFromTemplate(fight, changed.isCopy, changed.templateFor, changed.stamp);
    expect(updated.map((e) => e.name)).toEqual(["Ash Hound 1", "Ash Hound 2", "Askhund 3", "Askhund 4"]);
    expect(updated[0].notes).toContain("Toughness +6");
    expect(updated[0].weapon).toBe("Bite");
    expect(updated[2].notes).toContain(`${translate("creature.toughness", "sv")} +6`);
    expect(updated[2].weapon).toBe("Bett");
  });
});
