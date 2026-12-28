# Build Your Own Game System

This platform is **config-driven**: the engine (character sheets, campaigns, sessions,
DM tools, the wiki, the MCP server, the d20 mechanics) is generic, and each *game* is a
self-contained package under `src/systems/<name>/`. Swapping systems needs **no engine
code changes** - only data files and one environment variable.

The repo ships one sample system:

- **`example`** - a minimal, generic fantasy system. Copy it to start your own.

## The pieces of a system

A system is a directory `src/systems/<name>/` containing:

| File | What it defines |
|------|-----------------|
| `races.json` | Playable races/ancestries (name, HP, worthiness, starting weapon, stat bonuses) |
| `classes.json` | Character classes (resources, spell slots, abilities) |
| `religions.json` | Faiths/creeds (stat effects, restrictions) |
| `weapons.json` | Weapon catalogue + ammunition. A `cost` ("10 gp", "5 sp", "4 cp", or "1 gold") and a `shop` tier (`small`, `medium`, `large` or `never`; without it `large`) put an item in the DM's shop of that size and up |
| `armor.json` | Armor, shields, base AC, body-part slots. `cost` and `shop` as for weapons |
| `spells.json` | Spells grouped by class |
| `transforms.json` | Shapeshift/wildshape forms |
| `attributes.json` | Attributes + skills (field ids are **derived** from names - see below) |
| `theme.json` | Branding: name, tagline, accent colour, display font, avatar style, hero |
| `voidCorruption.json` | Stages of a corruption meter on the sheet, in order (name, description, boon, Void ability, price, and the stage where the DM takes over the character). `"stages": []` turns the meter off, as in `example` |
| `rules.json` | The rules block: the bounds and starting values of the sheet's values (willpower min, max, start and what a long rest gives back; `rest`, what the sheet's Short rest and Long rest buttons give back: an HP roll or full HP, Arcana or full Arcana, Weakened down or to 0, transform charges refilled, a reminder text, and whether a bleeding character gets nothing (leave `rest` out for no rest buttons), and `dmReleasesLong`: in a campaign a long rest waits until the DM releases it; `steal`, the sheet's "Steal from your companions" button: the skill rolled, the target's skill it is rolled against, the least of the skill to try, the DC base and least DC, an attribute divided and rounded down that the listed classes add, and `bagOpenMinutes`, how many minutes an opened bag stays open before the try is spent (1 to 120; without it, 5) (leave `steal` out for no button); `shop`, the DM's shop: how many silver make a gold and copper a silver, how Worthiness changes a price (cheaper by a percent from one value, dearer by a percent below another), `repairPercent`, what a repair of a fully broken item costs in percent of its price (without it, the whole price), and `sellPercent`, what the shop pays for an owned item it buys back in full condition, in percent of its price (less for damaged armor and shields, and the dearer percent less below that Worthiness; without it, 50); leave `shop` out for no shop; bleed and weakened max, and `gold.max`, the most of each coin a character holds: gold, silver and copper alike; worthiness min and max; the food die values, 0 being "not set"; weapons carried at once; how high spending XP raises one attribute or skill). A character save outside it is refused with the field named |
| `potions.json` | The potions a character carries, listed in the sheet's top band above the tabs: a stable `id` (what a character's count is stored under, never renamed), name and labels, effect (English and Swedish), what every new character starts with, starting counts per class, the classes that have it (empty: every class) and the most carried (0 is no cap). A save above the cap is refused. A `cost` and a `shop` tier sell it in the DM's shop |
| `creatures.json` | Bestiary values: threat tiers with their value bands, morale levels, the swarm size (`swarmSize`: from how many together a creature takes its swarm tier, or `null`), one stat row per creature (its `slug` is its page in the wiki book `wiki.book`, and the row goes after the paragraph with the text `wiki.after`, in a page's Swedish version `wiki.afterSv`). A creature's texts can have Swedish twins, each optional: `nameSv`, `armor.nameSv`, an attack's `nameSv` and `noteSv`, `traitsSv` and `victorySv`; a missing one shows the English text, and `traitsSv` replaces the whole trait list. Registered in `src/systems/index.ts` (`SEED_CREATURES`), read by the server only |
| `content/wiki.json` | Optional seed wiki (books → chapters → pages) |
| `index.ts` | Wires the JSON into a typed `GameSystem` object |

### The one subtle file: `attributes.json`

Character data is stored keyed on attribute/skill **names**, not on field ids. The field
ids (`strength_athletics`, …) are **derived** from the names via a slug convention, so you
only list attributes and their skills - the engine builds the rest. If you rename an
attribute or skill in an existing deployment, that is a data migration; adding new ones is
free. No attribute or skill name is written in the engine's code.

Each attribute and skill can also carry:

- `labelSv` / `labelEn` - the name shown in Swedish and English (without them, the name itself).
- `abbr` - a short form, shown as written. For an attribute it heads the narrow columns of the
  party overview and labels the transform form cards (without it, the first three letters).
  For a skill it is the token armor disadvantages write (`"-1 Stl"`); without it they write
  the skill's name (`"-1 Stealth"`). Two skills cannot share one.

## Creating a new system

1. **Copy the example:**
   ```bash
   cp -r src/systems/example src/systems/mygame
   ```
2. **Register it** in `src/systems/index.ts`:
   ```ts
   import { mygame } from "@/systems/mygame";
   export const SYSTEMS = { example, mygame };
   ```
   (and update `src/systems/mygame/index.ts` so its `id` / `name` read `"mygame"`).
3. **Edit the JSON** - races, classes, weapons, spells, etc. Keep the shapes; the types in
   `src/systems/types.ts` document every field.
   To take a class or religion out of the game without breaking the characters that have it,
   mark it `"retired": true` (in `/system-admin`, the "Retired" box) instead of deleting it:
   those characters keep it and everything it gives, but the wizard, the sheet, the API and
   the MCP no longer offer it for a new choice, and the wiki's arcana table and table picker
   leave it out.
4. **Brand it** in `theme.json` - name, tagline, `accentColor`, `displayFont`,
   `avatarStyle` (one of the [DiceBear](https://dicebear.com) styles in `AVATAR_STYLES`,
   `src/lib/avatar/styles.ts`: `adventurer`, `bottts`, `lorelei`, `micah`, …; `/system-admin` refuses to save any other name), and an optional `hero` block for the landing page.
5. **Pick it as active** with an env var:
   ```
   NEXT_PUBLIC_ACTIVE_SYSTEM=mygame
   ```
## Your wiki - manage it in the browser

You do **not** need to touch any files to build your wiki. The first account you register
becomes the **admin**; sign in and a **Wiki editor** appears in the sidebar (`/wiki-admin`).
There you create books, chapters, and pages with a rich-text editor and image uploads - it
all saves to the database and shows up on `/wiki` immediately. This is the normal way to run
a wiki.

The JSON seed below is **optional** - it's only for shipping *starter* content with your
system so a fresh install isn't empty:

```bash
npm run db:seed        # reads src/systems/<active>/content/wiki.json, idempotent
```

The seeder skips slugs that already exist and never overwrites content you've edited in the
UI, so it's safe to keep `content/wiki.json` as your "initial pages" and edit freely
afterwards in the browser.

## Verifying

```bash
NEXT_PUBLIC_ACTIVE_SYSTEM=mygame npm run build     # typechecks the code + bundles your data
npx vitest run src/systems/seed.test.ts             # checks your JSON against the schemas
```

The build does not validate the JSON itself: it is imported as data, so a wrong shape
only shows when the app reads it. `src/systems/seed.test.ts` parses every kind of every
system with the same Zod schemas the app's editor saves with, so run it before you deploy. The domain layer
(`src/lib/domain/*.ts`) exposes the same public API (`RACES`, `CLASSES`, …) regardless
of which system is active, so every screen works once the data passes.

## What stays generic (the engine)

You never need to touch these to make a new game: authentication (OIDC), the database
layer, character sheets, campaigns/sessions, DM tools, the wiki system, the MCP server, and
the d20 mechanics (rolls, HP, AC, slots, bonuses). `src/lib/domain/time.ts` (session time
phases) is engine, not content, and is deliberately shared across systems.
