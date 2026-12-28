import type { TokenRef } from "../auth/token-ref.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ApiClient } from "../api/client.js";
import * as wikiApi from "../api/wiki.js";
import { getGameData, potionLabel } from "../game-data/loader.js";
import type { GameDataType, PotionEntry } from "../game-data/types.js";
import { creatureByOldName, findCreatures, findTier, formatCreature, formatTierList, formatTiers } from "../game-data/creatures.js";
import { safeTool } from "./safe-tool.js";
import { text, asArray, asRecord, htmlToText } from "./helpers.js";
import { renderVoidStages } from "./characters/sheet.js";
import { abilitySlots } from "./characters/build.js";
import { SEARCH_LANG_HELP, WIKI_LANGS, wikiHtmlToText, type WikiTextLang } from "./wiki-text.js";
import { GAME } from "../prompts/game.js";

// Rough chars-per-token for size hints in the rules contents.
const TOKEN_CHARS = 3.5;
const DM_CHEAT_SHEET_SLUG = "dm-cheat-sheet";
// get_world_lore search: how many pages, and how much of each.
const LORE_RESULTS = 6;
const LORE_EXCERPT = 350;

/** The potions, one line each: what update_character's use_potion and potions name. */
export function renderPotions(potions: readonly PotionEntry[]): string {
  if (potions.length === 0) return "This game system has no potions.";
  const lines = potions.map((p) => {
    const who = p.onlyClasses.length ? ` | only ${p.onlyClasses.join(", ")}` : "";
    const max = p.max > 0 ? ` | at most ${p.max}` : "";
    const gives = [p.use?.hpDice ? `${p.use.hpDice} HP` : "", p.use?.arcana ? `${p.use.arcana} Arcana` : ""].filter(Boolean);
    const use = gives.length ? ` | the app applies ${gives.join(" and ")} up to the max` : "";
    return `**${potionLabel(p)}** (id: ${p.id})${who}${max}${use}${p.effect ? `: ${p.effect}` : ""}`;
  });
  return [
    "# Potions",
    "",
    ...lines,
    "",
    "A character's counts are on its sheet. Drinking one: update_character use_potion. The app takes one and applies what it lists above (never set that HP or Arcana again); any other effect is played out at the table. In a campaign only the DM sets the counts.",
  ].join("\n");
}

/**
 * A retired class or religion: the characters that already have it
 * keep it, but set_race_class_religion, create_character and update_character
 * refuse it for a new choice (retiredClass, retiredReligion).
 */
export function isRetired(entry: unknown): boolean {
  return typeof entry === "object" && entry !== null && (entry as { retired?: unknown }).retired === true;
}

/** The retired entries of a classes or religions list, as one closing line, or nothing. */
export function retiredLine(data: Readonly<Record<string, unknown>>): string {
  const names = Object.entries(data).filter(([, e]) => isRetired(e)).map(([n]) => n);
  return names.length ? `Retired (existing characters only, cannot be chosen): ${names.join(", ")}\n` : "";
}

export function registerGameDataTools(
  server: McpServer,
  client: ApiClient,
  token: TokenRef,
): void {
  safeTool(
    server,
    "get_game_data",
    "Get " + GAME.name + " game data: weapons, armor, shields, spells, races, classes, religions, attributes, void_corruption (the stages of the Void corruption meter), potions (id, name, effect, which classes carry each and the most one carries)",
    {
      type: z
        .enum([
          "weapons",
          "armor",
          "shields",
          "spells",
          "races",
          "classes",
          "religions",
          "attributes",
          "void_corruption",
          "potions",
        ])
        .describe("Type of game data to retrieve"),
    },
    async ({ type }) => {
      const gameData = getGameData();
      const dataType = type as GameDataType;
      if (dataType === "void_corruption") return text(renderVoidStages(gameData.voidCorruption?.stages ?? []));
      if (dataType === "potions") return text(renderPotions(gameData.potions));
      const data = gameData[dataType];

      if (!data) return text(`Unknown game data type: ${dataType}`);

      // Format based on type for readability
      if (dataType === "weapons") {
        const weaponsData = gameData.weapons;
        let output = "# Weapons\n\n";
        for (const w of weaponsData.weapons) {
          output += `**${w.name}** -- Type: ${w.type || "?"} | Ability: ${w.ability || "?"} | ATK: ${w.bonus || "?"} | DMG: ${w.damage || "?"} | RNG: ${w.range || "?"} | BRK: ${w.break || "?"}\n`;
        }
        return text(output.trim());
      }

      if (dataType === "armor") {
        const armorData = gameData.armor;
        let output = "# Armor\n\n";
        for (const a of armorData.armor) {
          output += `**${a.name}** -- ${a.bodypart || "?"} | HP: ${a.hp ?? "?"} | AC: ${a.ac ?? 0}${a.disadvantage ? ` | Disadvantage: ${a.disadvantage}` : ""}\n`;
        }
        return text(output.trim());
      }

      if (dataType === "shields") {
        const shieldsData = gameData.shields;
        let output = "# Shields\n\n";
        for (const s of shieldsData) {
          output += `**${s.name}** -- HP: ${s.hp ?? "?"} | AC: ${s.ac ?? 0} | DMG: ${s.damage || "?"}\n`;
        }
        return text(output.trim());
      }

      if (dataType === "races") {
        const racesData = gameData.races;
        let output = "# Races\n\n";
        for (const [name, r] of Object.entries(racesData.data)) {
          output += `**${name}**\n`;
          if (r.bonuses) output += `  Bonuses: ${(r.bonuses as string[]).join(", ")}\n`;
          if (r.startingEquipment)
            output += `  Starting Equipment: ${JSON.stringify(r.startingEquipment)}\n`;
          output += "\n";
        }
        return text(output.trim());
      }

      if (dataType === "classes") {
        const classesData = gameData.classes;
        let output = "# Classes\n\n";
        // A retired class is kept by the characters that have it and
        // never offered for a new choice: named on one line at the end.
        for (const [name, c] of Object.entries(classesData.data)) {
          if (isRetired(c)) continue;
          output += `**${name}**\n`;
          if (c.abilityType) output += `  Ability Type: ${c.abilityType}\n`;
          // How many abilities the class holds, as build_character counts them.
          output += `  Ability slots: ${abilitySlots(c)}\n`;
          if (c.bonuses) output += `  Bonuses: ${(c.bonuses as string[]).join(", ")}\n`;
          if (c.startingEquipment)
            output += `  Starting Equipment: ${JSON.stringify(c.startingEquipment)}\n`;
          output += "\n";
        }
        output += retiredLine(classesData.data);
        return text(output.trim());
      }

      if (dataType === "spells") {
        const spellsData = gameData.spells;
        let output = "# Spells by Class\n\n";
        for (const [className, spells] of Object.entries(spellsData)) {
          // A retired class's spells stay: its characters still cast them.
          output += `## ${className}${isRetired(gameData.classes.data[className]) ? " (retired: existing characters only)" : ""}\n`;
          for (const s of spells) {
            output += `- **${s.name}** -- Arcana: ${s.arcana || "-"} | Weakened: ${s.weakened || "-"}${s.gain ? ` | Gain: ${s.gain}` : ""}\n`;
          }
          output += "\n";
        }
        return text(output.trim());
      }

      if (dataType === "religions") {
        const religionsData = gameData.religions;
        let output = "# Religions\n\n";
        for (const [name, r] of Object.entries(religionsData.data)) {
          if (isRetired(r)) continue;
          output += `**${name}**`;
          if (r.description) output += `: ${r.description}`;
          output += "\n";
        }
        output += retiredLine(religionsData.data);
        return text(output.trim());
      }

      // attributes or fallback
      return text(JSON.stringify(data, null, 2));
    },
  );

  safeTool(
    server,
    "get_creature",
    "A bestiary creature's game values: tier, HP, armor, attacks (ATK, damage, range), reactions (Dodge, Parry, Toughness, Block), morale, traits and, for a creature without HP cap, its victory condition. Pass `name` (English or Swedish name, or wiki slug; part of a name lists the matches) or `tier` (a threat tier's id or name) to list its creatures. Without either: the threat tiers with their value bands. Use these values when you put a creature in an encounter.",
    {
      name: z.string().min(2).optional().describe("Creature name (English or Swedish) or wiki slug (e.g. 'Blink Dog', 'cave-toad'); part of a name lists the matches"),
      tier: z.string().min(2).optional().describe("Threat tier id or name (e.g. 'dangerous', 'Very dangerous') to list its creatures"),
    },
    async ({ name, tier }) => {
      const data = getGameData().creatures;
      if (!data.creatures.length && !data.tiers.length) return text("The game data has no creature values yet.");
      if (typeof name === "string") {
        const found = findCreatures(data, name);
        if (found.length === 1) return text(formatCreature(data, found[0]));
        if (found.length > 1) {
          return text(`Several creatures match "${name}": ${found.map((c) => `${c.name} [${c.slug}]`).join(", ")}. Ask again with one of them.`);
        }
        const renamed = await creatureByOldName(client, data, name);
        if (renamed) return text(`"${name}" is now called ${renamed.name}.\n\n${formatCreature(data, renamed)}`);
        return text(`No creature named "${name}". The bestiary's creatures are listed per tier; ask without a name for the tiers.`);
      }
      if (typeof tier === "string") {
        const t = findTier(data, tier);
        if (!t) return text(`No threat tier "${tier}". Tiers: ${data.tiers.map((x) => x.labelEn || x.id).join(", ")}.`);
        return text(formatTierList(data, t));
      }
      return text(formatTiers(data));
    },
  );

  safeTool(
    server,
    "get_world_lore",
    "Find " + GAME.name + " lore: places, creatures, factions, history, religion. A book name (\"bestiary\", \"the world\", \"organizations\", \"nature\", \"religion\", \"artifacts\", \"lore\") returns that book's index; any other topic returns the best-matching pages with a short excerpt. Read a full page with read_wiki_page(book_slug, page_slug).",
    {
      topic: z.string().min(2).describe("A book name for its index, or a search term (e.g. 'wolf', 'harbour town', 'necromancer')"),
      lang: z.enum(WIKI_LANGS).optional().describe(SEARCH_LANG_HELP),
    },
    async ({ topic, lang }) => {
      const asked = lang as WikiTextLang | undefined;
      const topicStr = (topic as string).trim();
      const needle = topicStr.toLowerCase();
      const books = asArray(await wikiApi.listBooks(client));
      const bookSlugById = new Map(books.map((b) => [Number(b.id), String(b.slug ?? "")]));

      // A book name gives its index: chapters with page titles and slugs.
      const book = books.find((b) => {
        const slug = String(b.slug ?? "").toLowerCase();
        const title = String(b.title ?? "").toLowerCase();
        if (slug === needle || title === needle) return true;
        // A short term ("art", "the") is a search, not a book name; a longer
        // one may still be a singular or partial name ("artifact").
        return needle.length >= 5 && (slug.startsWith(needle) || title.startsWith(needle));
      });
      if (book) {
        const tree = asRecord(await wikiApi.getBook(client, String(book.slug), false, asked));
        const chapters = asArray(tree.chapters ?? []);
        const pages = asArray(tree.pages ?? []);
        let output = `# ${tree.title ?? book.title} (book_slug "${book.slug}", ${pages.length} pages)\n`;
        if (tree.description) output += `${tree.description}\n`;
        const groups = [...chapters.map((c) => ({ id: Number(c.id), title: String(c.title ?? ""), desc: String(c.description ?? "") })), { id: -1, title: "Other", desc: "" }];
        for (const g of groups) {
          const inGroup = pages.filter((p) => (g.id === -1 ? !chapters.some((c) => Number(c.id) === Number(p.chapterId)) : Number(p.chapterId) === g.id));
          if (!inGroup.length) continue;
          output += `\n## ${g.title}${g.desc ? ` -- ${g.desc}` : ""}\n`;
          output += inGroup.map((p) => `${p.title} [${p.slug}]`).join(", ") + "\n";
        }
        output += `\nRead one with read_wiki_page("${book.slug}", page_slug).`;
        return text(output.trim());
      }

      const results = asArray(await wikiApi.searchWiki(client, topicStr, { limit: LORE_RESULTS, lang: asked }));
      if (!results.length) return text(`No wiki results for "${topicStr}". Try a broader term, or a book name such as "bestiary" or "the world".`);

      let output = `# Lore: ${topicStr}\n`;
      for (const page of results) {
        let excerpt = String(page.summary ?? "");
        if (!excerpt && page.id != null) {
          try {
            excerpt = String(asRecord(await wikiApi.getPage(client, Number(page.id), asked)).content ?? "");
          } catch (err) {
            excerpt = `(excerpt unavailable: ${err instanceof Error ? err.message : String(err)})`;
          }
        }
        excerpt = htmlToText(excerpt).replace(/\s+/g, " ").trim();
        if (excerpt.length > LORE_EXCERPT) excerpt = `${excerpt.slice(0, LORE_EXCERPT)}...`;
        output += `\n## ${page.title} -- read_wiki_page("${bookSlugById.get(Number(page.bookId)) ?? "?"}", "${page.slug}")\n${excerpt}\n`;
      }
      return text(output.trim());
    },
  );

  safeTool(
    server,
    "get_rules",
    GAME.name + " rules, one section at a time. Without `section` you get the table of contents (with sizes) and the compact DM cheat sheet (~1.5k tokens). Pass a section name (e.g. \"combat\", \"magic\", \"status\", \"resources\") when a ruling comes up. `section: \"all\"` returns the whole rulebook (~26k tokens); avoid it.",
    {
      section: z
        .string()
        .optional()
        .describe(
          "Section name or part of it (e.g. 'combat', 'magic', 'character creation'). Omit for contents + DM cheat sheet; 'all' for the whole book.",
        ),
    },
    async ({ section }) => {
      let unavailable = "";
      // Hämta regelboken direkt (med brödtext) - inte fritextsök på "rules" (som rankar
      // lore-/session-sidor högre och dessutom aldrig får ut content).
      try {
        const books = asArray(await wikiApi.listBooks(client));
        const rulesBook = books.find(
          (b) =>
            b.slug === "rules-and-reference" ||
            /\brules?\b/i.test(String(b.title ?? b.name ?? "")),
        );
        if (rulesBook?.slug) {
          const book = asRecord(
            await wikiApi.getBook(client, String(rulesBook.slug), true),
          );
          const pages = asArray(book.pages ?? []);
          if (pages.length > 0) {
            // Filtrera till en sektion om angiven (substring på titel/slug); annars hela verket.
            const sectionStr = (section as string | undefined)?.trim().toLowerCase();
            if (!sectionStr) {
              // Contents with sizes plus the DM cheat sheet: enough to run a
              // scene, and it tells the AI what to fetch next.
              const toc = pages
                .map((p) => `- ${p.title ?? p.name} (~${Math.ceil(htmlToText(String(p.content ?? "")).length / TOKEN_CHARS / 100) * 100} tokens)`)
                .join("\n");
              const cheat = pages.find((p) => String(p.slug ?? "") === DM_CHEAT_SHEET_SLUG);
              let output = `# ${book.title ?? `${GAME.name} Game Rules`}: contents\n\nFetch one section with get_rules(section).\n\n${toc}\n`;
              if (cheat?.content) output += `\n## ${cheat.title}\n${wikiHtmlToText(String(cheat.content))}\n`;
              return text(output.trim());
            }
            let selected = pages;
            if (sectionStr !== "all") {
              selected = pages.filter(
                (p) =>
                  String(p.title ?? p.name ?? "").toLowerCase().includes(sectionStr) ||
                  String(p.slug ?? "").toLowerCase().includes(sectionStr),
              );
              if (selected.length === 0) {
                const titles = pages
                  .map((p) => `"${p.title ?? p.name}"`)
                  .join(", ");
                return text(
                  `No rules section matching "${section}". Available sections: ${titles}.`,
                );
              }
            }
            let output = `# ${book.title ?? `${GAME.name} Game Rules`}${sectionStr !== "all" ? ` - ${section}` : ""}\n\n`;
            for (const page of selected) {
              output += `## ${page.title ?? page.name ?? "Untitled"}\n`;
              if (page.content) output += wikiHtmlToText(String(page.content)) + "\n\n";
              else if (page.summary) output += String(page.summary) + "\n\n";
            }
            return text(output.trim());
          }
        }
      } catch (err) {
        // Falls through to the game data, but says so: this used to read as
        // the rules (only the attribute list) with no sign anything failed.
        unavailable = err instanceof Error ? err.message.slice(0, 120) : String(err);
      }

      // Fallback: return attribute data as basic rules reference
      const gameData = getGameData();
      const attrs = gameData.attributes;
      let output = unavailable
        ? `NOTE: The rules book could not be read (${unavailable}). Only the attribute list below; try get_rules again shortly.\n\n# ${GAME.name} Rules Reference\n\n`
        : `NOTE: No rules book in the wiki. Only the attribute list below.\n\n# ${GAME.name} Rules Reference\n\n`;
      output += "## Attributes\n";
      if (attrs.attributeNames?.length) {
        output += `Attributes: ${attrs.attributeNames.join(", ")}\n`;
      }
      if (attrs.skillNames?.length) {
        output += `Skills: ${attrs.skillNames.join(", ")}\n`;
      }
      output +=
        "\nFor full rules, check the wiki with get_world_lore.\n";
      return text(output.trim());
    },
  );
}
