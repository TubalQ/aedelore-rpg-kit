import { describe, expect, it } from "vitest";
import { SYSTEMS } from "@/systems";
import type { BonusList, StructuredBonuses } from "@/systems/types";
import { ATTRIBUTE_NAMES, SKILL_NAMES, parseBonuses } from "./attributes";
import {
  WORTHINESS_BONUS_STAT,
  bonusLines,
  bonusTotalFor,
  formatStatBonus,
  isUnsignedBonusLine,
  raisingBonuses,
  readBonuses,
  withBonusLines,
} from "./rule-bonuses";
import { normalizeStatName, tAttr, tRaisingBonuses, tSkill } from "@/lib/i18n/game-terms";
import { getSystem } from "@/systems/runtime";
import type { Locale } from "@/stores/locale-store";

describe("readBonuses", () => {
  it("splits text lines into stat bonuses and notes, the notes word for word", () => {
    expect(readBonuses(["+2 Strength", "-1 Stealth", "−3 Luck", "Starting Gold: 10", "  HP Bonus: +2 "])).toEqual({
      bonuses: [
        { stat: "Strength", value: 2 },
        { stat: "Stealth", value: -1 },
        { stat: "Luck", value: -3 },
      ],
      notes: ["Starting Gold: 10", "  HP Bonus: +2 "],
    });
  });

  it("reads a line without a sign as a note, and says so", () => {
    expect(readBonuses(["2 Strength"])).toEqual({ bonuses: [], notes: ["2 Strength"] });
    expect(isUnsignedBonusLine("2 Strength")).toBe(true);
    expect(isUnsignedBonusLine("Spell Capacity: 12")).toBe(false);
  });

  it("gives the structured form back as it is, and nothing for none", () => {
    const structured: StructuredBonuses = { bonuses: [{ stat: "Wisdom", value: 1 }], notes: ["Darkvision"] };
    expect(readBonuses(structured)).toBe(structured);
    expect(readBonuses(undefined)).toEqual({ bonuses: [], notes: [] });
  });
});

describe("bonusLines", () => {
  it("serves stored lines unchanged and the structured form as lines, bonuses first", () => {
    const lines = ["Starting Gold: 1", "+1 Wisdom"];
    expect(bonusLines(lines)).toEqual(lines);
    expect(bonusLines({ bonuses: [{ stat: "Wisdom", value: 1 }, { stat: "Stealth", value: -2 }], notes: ["Darkvision"] })).toEqual([
      "+1 Wisdom",
      "-2 Stealth",
      "Darkvision",
    ]);
  });

  it("serves every entry's bonuses as lines and keeps its other fields", () => {
    const def = {
      names: ["Elf", "Orc"],
      data: {
        Elf: { name: "Elf", bonuses: ["+1 Wisdom", "Darkvision"] as BonusList },
        Orc: { name: "Orc", bonuses: { bonuses: [{ stat: "Strength", value: 2 }], notes: [] } as BonusList },
      },
    };
    expect(withBonusLines(def)).toEqual({
      names: ["Elf", "Orc"],
      data: { Elf: { name: "Elf", bonuses: ["+1 Wisdom", "Darkvision"] }, Orc: { name: "Orc", bonuses: ["+2 Strength"] } },
    });
  });

  it("formats zero with a plus and a row without a stat as its amount", () => {
    expect(formatStatBonus({ stat: "Luck", value: 0 })).toBe("+0 Luck");
    expect(formatStatBonus({ stat: "", value: 1 })).toBe("+1");
  });
});

describe("raisingBonuses and bonusTotalFor", () => {
  it("lists only the bonuses that raise something", () => {
    expect(raisingBonuses(["+1 Strength", "-1 Agility", "Darkvision", "+2 Wisdom"])).toEqual([
      { stat: "Strength", value: 1 },
      { stat: "Wisdom", value: 2 },
    ]);
  });

  it("sums one stat in either form, the name compared without case", () => {
    expect(bonusTotalFor(["-5 Worthiness", "+2 worthiness", "+1 Stealth"], WORTHINESS_BONUS_STAT)).toBe(-3);
    expect(bonusTotalFor({ bonuses: [{ stat: "Worthiness", value: -5 }], notes: [] }, WORTHINESS_BONUS_STAT)).toBe(-5);
  });
});

// ---------------------------------------------------------------------------
// The readers as they were before the shared reader, copied word for word, so
// that the test shows the new one gives the same for the data the seeds ship:
// the engine (attributes.ts parseBonuses), the religion's worthiness
// (starting-data.ts), the sheet and the wizard (a filter on "+" and tBonus)
// and the save check (system-data.ts checkBonus).
// ---------------------------------------------------------------------------

function legacyParseStatBonus(line: string): { value: number; name: string } | null {
  const match = line.trim().match(/^([+\-−])(\d+)\s+(.+)$/);
  if (!match) return null;
  return { value: (match[1] === "+" ? 1 : -1) * parseInt(match[2], 10), name: match[3].trim() };
}

function legacyParseBonuses(bonusStrings: readonly string[]): { attributes: Record<string, number>; skills: Record<string, number> } {
  const attributes: Record<string, number> = {};
  const skills: Record<string, number> = {};
  for (const str of bonusStrings) {
    const bonus = legacyParseStatBonus(str);
    if (!bonus) continue;
    const { value, name } = bonus;
    if ((ATTRIBUTE_NAMES as readonly string[]).includes(name)) {
      attributes[name] = (attributes[name] ?? 0) + value;
    } else if ((SKILL_NAMES as readonly string[]).includes(name)) {
      skills[name] = (skills[name] ?? 0) + value;
    }
  }
  return { attributes, skills };
}

function legacyWorthiness(lines: readonly string[]): number {
  let sum = 0;
  for (const line of lines) {
    const m = line.trim().match(/^([+\-−])(\d+)\s+(.+)$/);
    if (m && m[3].trim().toLowerCase() === "worthiness") sum += (m[1] === "+" ? 1 : -1) * Number(m[2]);
  }
  return sum;
}

function legacyTBonus(line: string, locale: Locale): string {
  const m = line.trim().match(/^([+\-−]\d+)\s+(.+)$/);
  if (!m) return line;
  const canonical = normalizeStatName(m[2]);
  if (!canonical) return line;
  const label = Object.hasOwn(getSystem().attributes.attributes, canonical) ? tAttr(canonical, locale) : tSkill(canonical, locale);
  return `${m[1]} ${label}`;
}

function legacyDisplay(lines: readonly string[], locale: Locale): string {
  return lines.filter((b) => b.startsWith("+")).map((b) => legacyTBonus(b, locale)).join(", ");
}

/** The stats of the lines the old save check read as stat bonuses (it did not require a sign). */
function legacyCheckedStats(lines: readonly string[]): string[] {
  return lines.flatMap((b) => {
    const m = b.match(/^[+-]?\d+\s+(.+)$/);
    return m ? [m[1].trim()] : [];
  });
}

/** Every race's, class's and religion's bonuses in a seed, as text lines (the structured form as bonusLines gives it). */
function seedBonusLists(id: string): [string, readonly string[]][] {
  const s = SYSTEMS[id];
  const named = (kind: string, data: Readonly<Record<string, { bonuses: BonusList }>>) =>
    Object.entries(data).map(([name, entry]): [string, readonly string[]] => [`${kind} "${name}"`, bonusLines(entry.bonuses)]);
  return [...named("race", s.races.data), ...named("class", s.classes.data), ...named("religion", s.religions.data)];
}

describe.each(Object.keys(SYSTEMS))("the old and the shared reader over the %s seed", (id) => {
  const lists = seedBonusLists(id);

  it("has bonuses to compare", () => {
    expect(lists.length).toBeGreaterThan(0);
  });

  it.each(lists)("%s: the same, read as lines and in the structured form", (_where, lines) => {
    const structured = readBonuses(lines);
    for (const form of [lines, structured, readBonuses(bonusLines(structured))] as BonusList[]) {
      expect(parseBonuses(form)).toEqual(legacyParseBonuses(lines));
      expect(bonusTotalFor(form, WORTHINESS_BONUS_STAT)).toBe(legacyWorthiness(lines));
      for (const locale of ["sv", "en"] as const) expect(tRaisingBonuses(form, locale)).toBe(legacyDisplay(lines, locale));
    }
    // The save check reads the same lines as stat bonuses, and the seeds have none without a sign.
    expect(structured.bonuses.map((b) => b.stat)).toEqual(legacyCheckedStats(lines));
    expect(lines.filter(isUnsignedBonusLine)).toEqual([]);
    // Nothing is lost: every line is a bonus or a note, and the lines come back as shipped.
    expect(structured.bonuses.length + structured.notes.length).toBe(lines.length);
    expect(bonusLines(lines)).toEqual([...lines]);
  });
});
