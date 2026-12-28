import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { exposeTool, opDescription, opRateLimit, opRole, opShape, runOp, type SafeToolOptions, type ToolResult } from "./safe-tool.js";
import { DM_NOTE_CATEGORIES, ENEMY_STATUSES, linkedTypeEnum, timeEnum, visibleToInput } from "./session/schemas.js";
import { SHOP_PRICE_TEXT_MAX } from "../game-data/contracts.js";

// The tools a client sees on the "full" and "play" profiles: a few broad
// tools built on the operations the tool modules define (safe-tool.ts). Each
// one maps its arguments onto an operation, so validation, permissions and
// the actual work stay in one place.

export type Profile = "full" | "play";

const READ = { annotations: { readOnlyHint: true, openWorldHint: false } } satisfies SafeToolOptions;
const WRITE = { annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false } } satisfies SafeToolOptions;
const DESTRUCTIVE = { annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false } } satisfies SafeToolOptions;

const sessionId = z.number().int().positive().describe("Session ID");
const campaignId = z.number().int().positive().describe("Campaign ID");
const characterId = z.number().int().positive().describe("Character ID");
const day = z.number().int().min(1).optional().describe("In-game day; needed when a name repeats on several days");
const time = timeEnum.optional().describe("Time of day; needed when a name repeats");

// Putting misc DM equipment on and taking it off (wear_item): on equip on the
// full profile, on update_character on play.
const wearFields = {
  wear: z.string().min(1).optional().describe("Misc DM equipment to put on: its exact name from get_character"),
  take_off: z.string().min(1).optional().describe("Misc DM equipment to take off: its exact name"),
};

const WEAR_DESCRIPTION =
  "Also put on (wear) or take off (take_off) misc DM equipment by name: each sort (armor wearSlots in get_game_data) holds up to its limit, and the answer says what is worn per sort.";

/** Takes off, then puts on, so one call can swap two pieces of the same sort. */
async function wearOps(server: McpServer, characterId: number, a: { wear?: string; take_off?: string }): Promise<ToolResult[]> {
  const results: ToolResult[] = [];
  if (a.take_off !== undefined) {
    results.push(await runOp(server, "wear_item", { character_id: characterId, action: "take_off", item_name: a.take_off }, { names: { item_name: "take_off" } }));
  }
  if (a.wear !== undefined) {
    results.push(await runOp(server, "wear_item", { character_id: characterId, action: "wear", item_name: a.wear }, { names: { item_name: "wear" } }));
  }
  return results;
}

/** Joins the results of several operations; an error in any marks the whole call. */
function combine(results: ToolResult[]): ToolResult {
  if (!results.length) return { content: [{ type: "text", text: "Nothing to do: pass at least one field to change." }], isError: true };
  return {
    content: [{ type: "text", text: results.map((r) => r.content.map((c) => c.text).join("\n")).join("\n\n") }],
    isError: results.some((r) => r.isError) || undefined,
  };
}

/** Offers an operation under its own name, description and schema. */
function passthrough(server: McpServer, name: string, options: SafeToolOptions): void {
  const description = opDescription(server, name);
  // The operation's own rate limit and role tag apply to the exposed tool.
  const limited = { ...options, rateLimit: options.rateLimit ?? opRateLimit(server, name), role: options.role ?? opRole(server, name) };
  exposeTool(server, name, description, opShape(server, name), (args) => runOp(server, name, args, { direct: true }), limited);
}

function registerOrientation(server: McpServer, profile: Profile): void {
  exposeTool(
    server,
    "list_campaigns",
    "Start here: the campaigns you run (with IDs) and your own characters (with IDs and the campaigns they play in).",
    {},
    async () => combine([await runOp(server, "list_campaigns", {}), await runOp(server, "list_my_characters", {})]),
    READ,
  );
  passthrough(server, "get_campaign_state", READ);
  passthrough(server, "get_table", READ);
  passthrough(server, "get_session", READ);
  if (profile === "full") passthrough(server, "get_session_history", READ);
  passthrough(server, "search_sessions", READ);
  exposeTool(
    server,
    "get_character",
    'One character. view "sheet" (default): the live sheet with HP, resources, gear and notes. view "build": race, class, attributes, skills and abilities with the points left to spend.',
    { character_id: characterId, view: z.enum(["sheet", "build"]).optional().describe('"sheet" (default) or "build"') },
    async ({ character_id, view }) =>
      runOp(server, view === "build" ? "get_character_build" : "get_my_character", { character_id }),
    READ,
  );
}

function registerLookup(server: McpServer): void {
  // get_creature on both profiles: a DM preparing and the AI running play both
  // set up enemies from the bestiary's values.
  for (const name of ["get_rules", "get_game_data", "get_creature", "get_world_lore", "read_wiki_page"]) passthrough(server, name, READ);
}

function registerPlay(server: McpServer, profile: Profile): void {
  exposeTool(
    server,
    "mark",
    'Record that the party reached something in the session: kind "place" (visited), "npc" (met), "item" (found; given_to = the character who took it, which hands it to them: on their sheet, taken from anyone else) or "read_aloud" (read out). Match on the exact name shown by get_table / get_session.',
    {
      session_id: sessionId,
      kind: z.enum(["place", "npc", "item", "read_aloud"]),
      name: z.string().min(1).describe("Exact name (the title for a read-aloud)"),
      day,
      time,
      notes: z.string().optional().describe("Note appended to the record (not for read_aloud)"),
      given_to: z.string().optional().describe("item: the character who took it; it is handed to them"),
      actual_location: z.string().optional().describe("npc: where they actually appeared, if not where planned"),
    },
    async ({ session_id, kind, name, day: d, time: t, notes, given_to, actual_location }) => {
      const base = { session_id, day: d, time: t };
      switch (kind) {
        case "place":
          return runOp(server, "mark_place_visited", { ...base, place_name: name, notes }, { names: { place_name: "name" } });
        case "npc":
          return runOp(server, "mark_npc_met", { ...base, npc_name: name, notes, actual_location }, { names: { npc_name: "name" } });
        case "item":
          return runOp(server, "mark_item_found", { ...base, item_name: name, notes, given_to }, { names: { item_name: "name" } });
        case "read_aloud":
          return runOp(server, "mark_readaloud_read", { ...base, title: name }, { names: { title: "name" } });
      }
    },
    WRITE,
  );

  exposeTool(
    server,
    "encounter",
    'Run an encounter (a scene). action "start" when it begins, "complete" when it resolves, "replan" to set it back to planned; "damage" subtracts `amount` from an enemy\'s HP, "set_hp" sets it (use it to heal); "set_status" marks an enemy fighting, fled, surrendered or captured (`enemy_status`), so a fight can end without killing everyone; "add_from_stash" adds `count` copies of an enemy template (`stash_id`, from stash list) or a bestiary creature (`creature`: name or slug) with full HP, numbered after the enemies already there. Enemy names, HP and status are in get_table.',
    {
      session_id: sessionId,
      encounter_name: z.string().min(1).describe("Exact encounter name"),
      action: z.enum(["start", "complete", "replan", "damage", "set_hp", "set_status", "add_from_stash"]),
      enemy_name: z.string().optional().describe("damage / set_hp: exact enemy name"),
      amount: z.number().int().min(0).optional().describe("damage: points to subtract; set_hp: the new HP"),
      enemy_status: z.enum(ENEMY_STATUSES).optional().describe("set_status: the enemy's state"),
      notes: z.string().optional().describe("start / complete / replan: note appended to the encounter"),
      stash_id: z.number().int().positive().optional().describe("add_from_stash: an enemy template in the campaign stash"),
      creature: z.string().min(1).optional().describe("add_from_stash: a bestiary creature, name or slug"),
      count: z.number().int().min(1).max(20).optional().describe("add_from_stash: how many copies (default 1)"),
      day,
      time,
    },
    async ({ session_id, encounter_name, action, enemy_name, amount, enemy_status, notes, stash_id, creature, count, day: d, time: t }) => {
      const base = { session_id, encounter_name, day: d, time: t };
      if (action === "add_from_stash") return runOp(server, "add_enemies_from_stash", { ...base, stash_id, creature, count });
      if (action === "set_status") return runOp(server, "set_enemy_status", { ...base, enemy_name, status: enemy_status }, { names: { status: "enemy_status" } });
      if (action === "damage") return runOp(server, "damage_enemy", { ...base, enemy_name, damage: amount }, { names: { damage: "amount" } });
      if (action === "set_hp") return runOp(server, "update_enemy_hp", { ...base, enemy_name, hp: amount }, { names: { hp: "amount" } });
      const status = action === "start" ? "started" : action === "complete" ? "completed" : "planned";
      return runOp(server, "set_encounter_status", { ...base, status, notes });
    },
    WRITE,
  );

  exposeTool(
    server,
    "log",
    'Write to the session log as play happens. kind "event" (what happened; shown to players unless visible_to says otherwise), "turning_point" (a choice that changes the story; consequence = what it leads to) or "dm_note" (private; category plot/mechanic/npc/plan/reminder). Pass the day and time from get_table so the entry lands in the right scene.',
    {
      session_id: sessionId,
      kind: z.enum(["event", "turning_point", "dm_note"]),
      text: z.string().min(1),
      day,
      time,
      consequence: z.string().optional().describe("turning_point: what it leads to"),
      category: z.enum(DM_NOTE_CATEGORIES).optional().describe("dm_note category (default plan)"),
      linked_type: linkedTypeEnum.optional().describe("event / turning_point: what it is about"),
      linked_to: z.string().optional().describe("event / turning_point: exact name of that place, encounter or NPC"),
      visible_to: visibleToInput.optional(),
    },
    async ({ session_id, kind, text, day: d, time: t, consequence, category, linked_type, linked_to, visible_to }) => {
      if (kind === "dm_note") return runOp(server, "add_dm_note", { session_id, text, category });
      const shared = { session_id, day: d, time: t, linked_type, linked_to, visible_to };
      if (kind === "turning_point") return runOp(server, "add_turning_point", { ...shared, description: text, consequence }, { names: { description: "text" } });
      return runOp(server, "add_event", { ...shared, text });
    },
    WRITE,
  );

  const updateShape = {
    character_id: characterId,
    hp: z.number().int().min(0).optional(),
    arcana: z.number().int().min(0).optional(),
    willpower: z.number().int().min(0).optional(),
    worthiness: z.number().int().optional(),
    bleed: z.number().int().min(0).optional(),
    weakened: z.number().int().min(0).optional(),
    gold: z.number().int().min(0).optional().describe("Gold (gp)"),
    silver: z.number().int().min(0).optional().describe("Silver (sp)"),
    copper: z.number().int().min(0).optional().describe("Copper (cp)"),
    food: z.number().int().min(0).optional(),
    armor_piece: z.string().optional().describe('Body part (e.g. chest) or "shield"'),
    armor_hp: z.number().int().min(0).optional().describe("New current HP of armor_piece"),
    note: z.string().optional().describe("Appended to the character's notes"),
    use_potion: z.string().min(1).optional().describe("Drink one potion: its id or English name; the app takes one and applies its HP or Arcana"),
    potions: z
      .record(z.string().min(1), z.number().int().min(0).max(999))
      .optional()
      .describe('Set potion counts (new values, not deltas) by id or English name, e.g. { "healing-potion": 2 }; in a campaign only its DM'),
    void_corruption: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe("[DM only] Void corruption step: 0 is no stage, up to the number of stages (void_corruption in get_game_data); from the stage where the DM takes over it cannot be lowered step by step, only released with release_void_corruption"),
    release_void_corruption: z
      .literal(true)
      .optional()
      .describe("[DM only] true: release the character from Void corruption, back to 0 from any stage, also where the DM has taken over. Not together with void_corruption"),
  };
  const updateCharacter = async (a: z.infer<z.ZodObject<typeof updateShape>>): Promise<ToolResult[]> => {
    const results: ToolResult[] = [];
    const stats = { hp: a.hp, arcana: a.arcana, willpower: a.willpower, worthiness: a.worthiness, bleed: a.bleed, weakened: a.weakened };
    if (Object.values(stats).some((v) => v !== undefined)) results.push(await runOp(server, "update_hp", { character_id: a.character_id, ...stats }));
    if ([a.gold, a.silver, a.copper, a.food].some((v) => v !== undefined)) {
      results.push(await runOp(server, "update_inventory", { character_id: a.character_id, gold: a.gold, silver: a.silver, copper: a.copper, food: a.food }));
    }
    if (a.armor_piece !== undefined || a.armor_hp !== undefined) results.push(await runOp(server, "update_equipment_hp", { character_id: a.character_id, piece: a.armor_piece, hp: a.armor_hp }, { names: { piece: "armor_piece", hp: "armor_hp" } }));
    if (a.note) results.push(await runOp(server, "add_notes", { character_id: a.character_id, text: a.note }, { names: { text: "note" } }));
    if (a.potions !== undefined) results.push(await runOp(server, "set_potions", { character_id: a.character_id, potions: a.potions }));
    if (a.use_potion !== undefined) results.push(await runOp(server, "use_potion", { character_id: a.character_id, potion: a.use_potion }, { names: { potion: "use_potion" } }));
    // The DM's Void corruption step: its own DM endpoint in the app,
    // which refuses anyone but the campaign's DM.
    if (a.void_corruption !== undefined && a.release_void_corruption) {
      results.push({ content: [{ type: "text", text: "Pass void_corruption or release_void_corruption, not both: a release sets the step to 0. Void corruption was not changed." }], isError: true });
    } else if (a.release_void_corruption) {
      results.push(await runOp(server, "release_void_corruption", { character_id: a.character_id }));
    } else if (a.void_corruption !== undefined) {
      results.push(await runOp(server, "set_void_corruption", { character_id: a.character_id, level: a.void_corruption }, { names: { level: "void_corruption" } }));
    }
    return results;
  };
  const updateDescription =
    "Keep a character sheet true as play happens. Set any of: current hp, arcana, willpower, worthiness, bleed, weakened (new values, not deltas; hp and arcana stop at the sheet's maximum); the coins gold, silver and copper (each on its own, 1 gp = 100 sp, 1 sp = 100 cp: make change yourself) and food; one armor piece's HP (armor_piece = body part or \"shield\"); potion counts (potions; in a campaign only its DM) or one potion drunk (use_potion: the app takes one and applies the HP or Arcana it gives, so never set those again; any other effect is played out at the table); or append a note to the Lore tab. Rests go through rest, purchases and sales through shop: not through these fields. The campaign's DM also sets void_corruption (the Void corruption step) or releases it to 0 (release_void_corruption). Only the fields you pass change.";
  if (profile === "play") {
    exposeTool(
      server,
      "update_character",
      `${updateDescription} ${WEAR_DESCRIPTION}`,
      { ...updateShape, ...wearFields },
      async (a) => combine([...(await updateCharacter(a)), ...(await wearOps(server, a.character_id, a))]),
      WRITE,
    );
  } else {
    exposeTool(server, "update_character", updateDescription, updateShape, async (a) => combine(await updateCharacter(a)), WRITE);
  }

  exposeTool(
    server,
    "rest",
    'Rests, through the app, which rolls and gives back what the rules say (HP, arcana, weakened, willpower, transform charges) and saves it: never set those values yourself for a rest. action "short" or "long" for a character (character_id). In a campaign whose rules say so a long rest waits for the DM: the sheet says whether it is released, and the DM releases one long rest for every character with action "release_long" (campaign_id). A bleeding, transformed or downed character cannot rest; the answer says why.',
    {
      action: z.enum(["short", "long", "release_long"]),
      character_id: characterId.optional().describe("short / long: the character resting"),
      campaign_id: campaignId.optional().describe("release_long: the DM's campaign"),
    },
    async ({ action, character_id, campaign_id }) => {
      if (action === "release_long") return runOp(server, "release_long_rest", { campaign_id });
      return runOp(server, "rest_character", { character_id, kind: action });
    },
    WRITE,
  );

  exposeTool(
    server,
    "hand_over",
    'A character gives something it holds to another character in the same campaign (a move, as the sheet\'s Give button): kind "inventory" a pack row by row_id (the whole stack, or count of it), "quest" a quest item or "equipment" DM equipment by stash_id (row_id and stash_id are on the sheet). to = the recipient\'s character name or id. A free pick never moves, and starting gear stays until the race and class step is locked.',
    {
      character_id: characterId.describe("The giver"),
      to: z.union([z.string().min(1), z.number().int().positive()]).describe("The recipient: character name or id"),
      kind: z.enum(["inventory", "quest", "equipment"]),
      row_id: z.string().optional().describe("inventory: the pack row's row_id"),
      count: z.number().int().optional().describe("inventory: how many of the stack (default all)"),
      stash_id: z.number().int().positive().optional().describe("quest / equipment: its stash_id"),
      name: z.string().optional().describe("quest / equipment without a stash_id: the exact name"),
    },
    async (a) => runOp(server, "give_to_character", a),
    WRITE,
  );

  exposeTool(
    server,
    "steal",
    'Stealing from a companion (another player\'s character in the campaign), through the app, which rolls and keeps the one try (back after a long rest or when the DM resets it). Player actions, with character_id = the thief: "view" (the try, the companions, an open bag), "open" (target = companion name or id: a roll to open the bag; it stays open a few minutes), "take" (item = the key or name of one thing in the open bag: a second roll; a pack row goes whole), "close" (closes the bag without taking; the try is spent), "seen" (marks failed tries against the character as read; who tried is never shown). The DM: "log" (campaign_id: every roll with the DC) and "reset" (campaign_id, character_id: give the try back). Never tell the thief the DC.',
    {
      action: z.enum(["view", "open", "take", "close", "seen", "log", "reset"]),
      character_id: characterId.optional().describe("The thief (reset: the character to reset)"),
      campaign_id: campaignId.optional().describe("log / reset: the DM's campaign"),
      target: z.union([z.string().min(1), z.number().int().positive()]).optional().describe("open: the companion's name or id"),
      item: z.string().optional().describe("take: the thing's key from the view, or its name"),
    },
    async ({ action, character_id, campaign_id, target, item }) => {
      switch (action) {
        case "view":
          return runOp(server, "get_steal_view", { character_id });
        case "open":
          return runOp(server, "steal_open", { character_id, target });
        case "take":
          return runOp(server, "steal_take", { character_id, item });
        case "close":
          return runOp(server, "steal_close", { character_id });
        case "seen":
          return runOp(server, "steal_seen", { character_id });
        case "log":
          return runOp(server, "get_theft_log", { campaign_id });
        case "reset":
          return runOp(server, "reset_steal", { campaign_id, character_id });
      }
    },
    WRITE,
  );

  exposeTool(
    server,
    "shop",
    'The campaign\'s shop, through the app, which prices everything (Worthiness, damage, the sale share): never work a price out or change coins yourself for a trade. action "status" (campaign_id: open or closed, and the size), "catalog" (character_id, kind?: what it sells the character with each key and price, the repairs, and the pack rows it buys back), "buy" (character_id, item = key or name, quantity?), "repair" (character_id, slots? default all), "sell" (character_id, row_id, quantity?) and "haggle" (character_id: once per visit to a small, medium or large shop, the app rolls against a DC it never tells; a win makes the visit\'s purchases cheaper, a loss dearer). A small, medium or large shop is a visit: its shelf, prices, stock and merchant are rolled when it opens and stay until the DM rolls it again. buy, repair and sell take two calls: the first says the price and pays nothing; tell the player, and when they agree call again with confirm_price = that total in cp. A price that changed in between is refused and nothing is paid. The custom shop sells the DM\'s own equipment: one at a time (no quantity), one of each per character, while stock lasts; any open shop repairs held DM items that have a price. The DM: "open" (campaign_id, size: small, medium, large or custom; opening again rolls a new visit), "reroll" (campaign_id: a new visit at the same size), "merchant" (campaign_id, name?: the visit\'s merchant renamed; no name gives back the rolled one), "close" (campaign_id), "log" (campaign_id: every trade) and "set_item" (campaign_id, stash_id, price?, stock?, included?: a stash equipment entry\'s price, stock and whether the custom shop offers it).',
    {
      action: z.enum(["status", "catalog", "buy", "repair", "sell", "haggle", "open", "close", "reroll", "merchant", "log", "set_item"]),
      character_id: characterId.optional().describe("catalog / buy / repair / sell / haggle: the character trading"),
      campaign_id: campaignId.optional().describe("status / open / close / reroll / merchant / log / set_item: the campaign"),
      kind: z.string().optional().describe("catalog: only this kind (weapon, ammunition, armor, shield, potion; equipment for the DM's items)"),
      item: z.string().optional().describe("buy: the offer's key from the catalog, or its name"),
      quantity: z.number().int().optional().describe("buy / sell: how many (default 1; a DM item is always 1)"),
      slots: z.array(z.string()).optional().describe("repair: slots from the catalog (default all)"),
      row_id: z.string().optional().describe("sell: the pack row's row_id"),
      confirm_price: z.number().int().optional().describe("buy / repair / sell: the total in cp the first call said"),
      size: z.string().optional().describe("open: the shop's size"),
      stash_id: z.number().int().positive().optional().describe("set_item: the equipment's stash_id from stash action list"),
      price: z.string().optional().describe(`set_item: the price as the game writes prices ("5 gp"), at most ${SHOP_PRICE_TEXT_MAX} characters; "" clears it`),
      stock: z.number().int().optional().describe("set_item: how many are left now (0-999)"),
      included: z.boolean().optional().describe("set_item: whether the custom shop offers it (it needs a price)"),
      name: z.string().optional().describe("merchant: the merchant's name for this visit (at most 100 characters); left out or \"\" gives back the rolled name"),
    },
    async ({ action, character_id, campaign_id, kind, item, quantity, slots, row_id, confirm_price, size, stash_id, price, stock, included, name }) => {
      switch (action) {
        case "status":
          return runOp(server, "get_shop_status", { campaign_id });
        case "catalog":
          return runOp(server, "get_shop_catalog", { character_id, kind });
        case "buy":
          return runOp(server, "shop_buy", { character_id, item, quantity, confirm_price });
        case "repair":
          return runOp(server, "shop_repair", { character_id, slots, confirm_price });
        case "sell":
          return runOp(server, "shop_sell", { character_id, row_id, quantity, confirm_price });
        case "haggle":
          return runOp(server, "shop_haggle", { character_id });
        case "open":
        case "close":
        case "reroll":
          return runOp(server, "set_shop", { campaign_id, action, size });
        case "merchant":
          return runOp(server, "set_shop", { campaign_id, action, name });
        case "log":
          return runOp(server, "get_shop_log", { campaign_id });
        case "set_item":
          return runOp(server, "set_shop_item", { campaign_id, stash_id, price, stock, included });
      }
    },
    WRITE,
  );

  exposeTool(
    server,
    "give",
    'Give a character something. what "xp" (amount), "stash_item" (an item or piece of equipment from the campaign stash by stash_id; the stash keeps it) or "quest_item" (a new story item by name and description). Make new equipment in the stash first (stash action "add_equipment"). A player handing something to another character uses hand_over.',
    {
      campaign_id: campaignId,
      character_id: characterId,
      what: z.enum(["xp", "stash_item", "quest_item"]),
      amount: z.number().int().optional().describe("xp: points to give"),
      stash_id: z.number().int().positive().optional().describe("stash_item: id from stash action list or get_table"),
      name: z.string().optional().describe("quest_item: name"),
      description: z.string().optional().describe("quest_item: description"),
    },
    async ({ campaign_id, character_id, what, amount, stash_id, name, description }) => {
      if (what === "xp") return runOp(server, "give_xp", { campaign_id, character_id, amount });
      if (what === "stash_item") return runOp(server, "handout_box_item", { campaign_id, character_id, item_id: stash_id }, { names: { item_id: "stash_id" } });
      return runOp(server, "give_item", { campaign_id, character_id, name, description });
    },
    WRITE,
  );

  const equipmentFields = Object.fromEntries(
    Object.entries(opShape(server, "add_box_equipment")).filter(([k]) => k !== "campaign_id" && k !== "name"),
  );
  const equipmentNames = Object.fromEntries(Object.keys(equipmentFields).map((k) => [k, `equipment.${k}`]));
  const enemyFields = Object.fromEntries(
    Object.entries(opShape(server, "add_box_enemy")).filter(([k]) => k !== "campaign_id" && k !== "name"),
  );
  const enemyNames = Object.fromEntries(Object.keys(enemyFields).map((k) => [k, `enemy.${k}`]));
  exposeTool(
    server,
    "stash",
    'The campaign stash (förråd): DM-made items, equipment, NPCs, enemy templates and places kept for the campaign. action "list", "add_quest_item" (name, description), "add_equipment" (name + equipment fields; weapons/armor with stats, rarity and bonuses), "add_npc" (name, role, description: shared by every session the NPC is placed in), "add_enemy" (name + enemy fields without HP and status) or "add_place" (name, description: shared by every session that visits it; place names are unique in the campaign). Hand items and equipment out with give(what "stash_item"); put an NPC or a place in a session with add_to_session (kind npc or place, stashId); copy an enemy template into an encounter with encounter(action "add_from_stash"); remove an entry with remove_from_stash.',
    {
      campaign_id: campaignId,
      action: z.enum(["list", "add_quest_item", "add_equipment", "add_npc", "add_enemy", "add_place"]),
      name: z.string().optional().describe("add_*: name"),
      role: z.string().optional().describe("add_npc: role"),
      description: z.string().optional().describe("add_quest_item / add_npc / add_place: description"),
      equipment: z.object(equipmentFields).partial().optional().describe("add_equipment: type is required; the rest as needed"),
      enemy: z.object(enemyFields).partial().optional().describe("add_enemy: maxHp, role, disposition, armor, weapon, atkBonus, dmg, notes"),
    },
    async ({ campaign_id, action, name, role, description, equipment, enemy }) => {
      if (action === "add_enemy") return runOp(server, "add_box_enemy", { ...(enemy ?? {}), role: enemy?.role ?? role, campaign_id, name }, { names: enemyNames });
      if (action === "list") return runOp(server, "list_campaign_box", { campaign_id });
      if (action === "add_quest_item") return runOp(server, "add_box_quest_item", { campaign_id, name, description });
      if (action === "add_npc") return runOp(server, "add_box_npc", { campaign_id, name, role, description });
      if (action === "add_place") return runOp(server, "add_box_place", { campaign_id, name, description });
      return runOp(server, "add_box_equipment", { ...(equipment ?? {}), campaign_id, name }, { names: equipmentNames });
    },
    WRITE,
  );

  // Its own tool so the client can ask before it (destructive): the entry
  // is deleted for good, it cannot be restored.
  exposeTool(
    server,
    "remove_from_stash",
    "Delete one entry from the campaign stash for good; it cannot be undone. Copies already handed out stay with their holders. Ask the user first unless they asked for it.",
    {
      campaign_id: campaignId,
      stash_id: z.number().int().positive().describe("The entry, from stash(list)"),
    },
    async ({ campaign_id, stash_id }) =>
      runOp(server, "remove_box_item", { campaign_id, item_id: stash_id }, { names: { item_id: "stash_id" } }),
    DESTRUCTIVE,
  );

  exposeTool(
    server,
    "add_to_session",
    'Add one record to a session, e.g. something you just made up in play so it becomes canon. kind and the fields it needs: place {name, description, day, time, stashId?} (a place with the name of a stash place is a visit to it and shares its name and description, the answer says so); npc {name, day, time, plannedLocation, role?, description?, disposition?, stashId?, new?} (an NPC with exactly the name of one stash NPC is linked to it and shares its name, role and description, the answer says so; new: true makes a separate one); encounter {name, location, day, time, enemies?: [{name, hp, role?, armor?, weapon?, atkBonus?, dmg?}], tactics?, loot?}; item {name, description, day, time, plannedLocation}; read_aloud {title, text, day, time, linkedType, linkedTo}; equipment {name, type, ...stats, day?, time?}. Every kind also takes visibleTo: "all" (default), "dm" or a list of character names. Unknown fields are refused. A place link (plannedLocation, location, linkedTo of a place) must name a place in the session or the stash, else nothing is saved. day is a number, time one of dawn/morning/noon/afternoon/dusk/evening/night.' + (profile === "full" ? " For many records at once use import_content." : ""),
    {
      session_id: sessionId,
      kind: z.enum(["place", "npc", "encounter", "item", "read_aloud", "equipment"]),
      fields: z.record(z.string(), z.unknown()).describe("The record's fields for that kind (see description)"),
    },
    async ({ session_id, kind, fields }) => {
      const opName = kind === "read_aloud" ? "add_readaloud" : `add_${kind}`;
      return runOp(server, opName, { ...fields, session_id }, { strict: true });
    },
    WRITE,
  );
}

const EDIT_OPS = {
  place: ["update_place", "place_name"],
  npc: ["update_npc", "npc_name"],
  encounter: ["update_encounter", "encounter_name"],
  item: ["update_item", "item_name"],
  read_aloud: ["update_readaloud", "title"],
  equipment: ["update_equipment_item", "equipment_name"],
} as const;

const DELETE_OPS = {
  place: ["delete_place", "place_name"],
  npc: ["delete_npc", "npc_name"],
  encounter: ["delete_encounter", "encounter_name"],
  item: ["delete_item", "item_name"],
  read_aloud: ["delete_readaloud", "title"],
} as const;

function registerPrep(server: McpServer): void {
  passthrough(server, "import_content", WRITE);

  exposeTool(
    server,
    "edit_record",
    "Change fields on one existing record in a session (the name itself cannot change). fields is an object of the fields to set, e.g. {description, notes, day, time} for a place; {role, disposition, plannedLocation} for an NPC (role and description belong to its stash entry and change in every session that has it; a place's description belongs to its stash place the same way); {location, enemies, tactics, loot} for an encounter; {text, linkedTo} for a read-aloud.",
    {
      session_id: sessionId,
      kind: z.enum(["place", "npc", "encounter", "item", "read_aloud", "equipment"]),
      name: z.string().min(1).describe("Exact name (title for a read-aloud)"),
      fields: z.record(z.string(), z.unknown()),
      day,
      time,
    },
    async ({ session_id, kind, name, fields, day: d, time: t }) => {
      const [opName, key] = EDIT_OPS[kind];
      const slot = kind === "equipment" ? {} : { day: d, time: t };
      return runOp(server, opName, { session_id, [key]: name, fields, ...slot }, { names: { [key]: "name" } });
    },
    WRITE,
  );

  exposeTool(
    server,
    "delete_record",
    "Remove one record (place, npc, encounter, item or read_aloud) from a session. It goes to no trash; ask the user first unless they asked for it.",
    {
      session_id: sessionId,
      kind: z.enum(["place", "npc", "encounter", "item", "read_aloud"]),
      name: z.string().min(1).describe("Exact name (title for a read-aloud)"),
      day,
      time,
    },
    async ({ session_id, kind, name, day: d, time: t }) => {
      const [opName, key] = DELETE_OPS[kind];
      return runOp(server, opName, { session_id, [key]: name, day: d, time: t }, { names: { [key]: "name" } });
    },
    DESTRUCTIVE,
  );

  passthrough(server, "create_session", WRITE);
  exposeTool(
    server,
    "update_session",
    "Change a session: title, date, real-world location, in-game location, hook, prolog, summary (+ follow_up), or lock/unlock it (locked). Only the fields you pass change.",
    {
      session_id: sessionId,
      title: z.string().optional(),
      date: z.string().optional().describe("Real-world date, YYYY-MM-DD"),
      location: z.string().optional().describe("Where you play (real world)"),
      game_location: z.string().optional().describe("Where the party is in the world"),
      hook: z.string().optional(),
      prolog: z.string().optional(),
      summary: z.string().optional().describe("What happened; shown to players as the story so far"),
      follow_up: z.string().optional().describe("Shown to players: open threads the party takes to next session. No secrets or DM plans."),
      locked: z.boolean().optional().describe("true locks the session against edits, false unlocks"),
    },
    async (a) => {
      const results: ToolResult[] = [];
      const meta = { title: a.title, date: a.date, location: a.location, game_location: a.game_location };
      if (a.locked === false) results.push(await runOp(server, "unlock_session", { session_id: a.session_id }));
      if (Object.values(meta).some((v) => v !== undefined)) results.push(await runOp(server, "update_session_meta", { session_id: a.session_id, ...meta }));
      if (a.hook !== undefined) results.push(await runOp(server, "set_session_hook", { session_id: a.session_id, hook: a.hook }));
      if (a.prolog !== undefined) results.push(await runOp(server, "set_session_prolog", { session_id: a.session_id, prolog: a.prolog }));
      if (a.summary !== undefined) results.push(await runOp(server, "set_session_summary", { session_id: a.session_id, summary: a.summary, follow_up: a.follow_up }));
      if (a.locked === true) results.push(await runOp(server, "lock_session", { session_id: a.session_id }));
      return combine(results);
    },
    WRITE,
  );

  passthrough(server, "create_campaign", WRITE);
  exposeTool(
    server,
    "manage_campaign",
    'Campaign administration. action "update" (name, description), "share_code" (make an invite code), "revoke_share_code" (also removes every player, confirm with the DM first), "list_players", "list_characters", "kick_player" (player_id; the player is excluded and cannot rejoin with the code until the DM lifts it in the app), "leave" (leave a campaign you play in).',
    {
      campaign_id: campaignId,
      action: z.enum(["update", "share_code", "revoke_share_code", "list_players", "list_characters", "kick_player", "leave"]),
      name: z.string().optional(),
      description: z.string().optional(),
      player_id: z.string().uuid().optional().describe("kick_player: the player's user id from list_players"),
    },
    async ({ campaign_id, action, name, description, player_id }) => {
      switch (action) {
        case "update":
          return runOp(server, "update_campaign", { campaign_id, name, description });
        case "share_code":
          return runOp(server, "generate_share_code", { campaign_id });
        case "revoke_share_code":
          return runOp(server, "revoke_share_code", { campaign_id });
        case "list_players":
          return runOp(server, "list_players", { campaign_id });
        case "list_characters":
          return runOp(server, "list_campaign_characters", { campaign_id });
        case "kick_player":
          return runOp(server, "kick_player", { campaign_id, player_id });
        case "leave":
          return runOp(server, "leave_campaign", { campaign_id });
      }
    },
    DESTRUCTIVE,
  );
  passthrough(server, "join_campaign", WRITE);

  exposeTool(
    server,
    "trash",
    'Deleted campaigns, characters, sessions and wiki pages. action "list", or "restore" with type and id from the list.',
    {
      action: z.enum(["list", "restore"]),
      type: z.enum(["campaign", "character", "session", "wiki-book", "wiki-chapter", "wiki-page"]).optional(),
      id: z.number().int().positive().optional(),
    },
    async ({ action, type, id }) => (action === "list" ? runOp(server, "list_trash", {}) : runOp(server, "restore_item", { type, id })),
    WRITE,
  );
  exposeTool(
    server,
    "ready_campaigns",
    'Ready campaigns (Färdiga kampanjer) written to be played. action "list"; "read" with campaign_id (and session, a number, for one session in full; spoilers for the players); "import" with campaign_id makes it the user\'s own campaign, with them as DM.',
    {
      action: z.enum(["list", "read", "import"]),
      campaign_id: z.number().int().positive().optional().describe("Ready campaign ID from the list"),
      session: z.number().int().positive().optional().describe("With read: a session's number"),
    },
    async ({ action, campaign_id, session }) => {
      switch (action) {
        case "list":
          return runOp(server, "list_ready_campaigns", {});
        case "read":
          return runOp(server, "read_ready_campaign", { campaign_id, session });
        case "import":
          return runOp(server, "import_ready_campaign", { campaign_id });
      }
    },
    // Each action runs its operation with that operation's own rate limit (import: 5).
    WRITE,
  );
}

function registerCharacterBuild(server: McpServer): void {
  passthrough(server, "create_my_character", WRITE);
  exposeTool(
    server,
    "build_character",
    'Build a character, one step per call: race + character_class (+ religion), which applies starting stats and gear; then, after lock(race_class: true), attributes / skills (TOTAL creation points per exact name from get_game_data, e.g. {"<attribute>": 2}); abilities (spell/ability names for the class). Look up valid names with get_game_data.',
    {
      character_id: characterId,
      race: z.string().optional(),
      character_class: z.string().optional(),
      religion: z.string().optional(),
      attributes: z.record(z.string(), z.number().int().min(0)).optional(),
      skills: z.record(z.string(), z.number().int().min(0)).optional(),
      abilities: z.array(z.string().min(1)).optional().describe("Spell/ability names"),
    },
    async (a) => {
      const results: ToolResult[] = [];
      const wantsPoints = a.attributes !== undefined || a.skills !== undefined;
      if (a.race !== undefined || a.character_class !== undefined || a.religion !== undefined) {
        const step = await runOp(server, "set_race_class_religion", { character_id: a.character_id, race: a.race, character_class: a.character_class, religion: a.religion });
        results.push(step);
        // Points need race/class locked, which is the player's own step (lock).
        // Running set_attributes in the same call always failed with a bare
        // "lock race/class first" after the race step had already been saved.
        if (step.isError) return combine(results);
        if (wantsPoints) {
          results.push({
            content: [{ type: "text", text: "Not done yet: attributes and skills come after race/class is locked. Confirm the choice with the player, call lock(race_class: true), then build_character again with the points." }],
          });
          return combine(results);
        }
      }
      if (wantsPoints) {
        results.push(await runOp(server, "set_attributes", { character_id: a.character_id, attributes: a.attributes, skills: a.skills }));
      }
      if (a.abilities !== undefined) {
        results.push(await runOp(server, "set_abilities", { character_id: a.character_id, abilities: a.abilities.map((name) => ({ name })) }));
      }
      return combine(results);
    },
    WRITE,
  );
  exposeTool(
    server,
    "equip",
    "Equip game-data gear: a weapon in slot 1-3 (weapon_slot + weapon_name), an armor piece on a body part (body_part + armor_name) and/or a shield (shield_name). Stats come from get_game_data. " + WEAR_DESCRIPTION,
    {
      character_id: characterId,
      weapon_slot: z.number().int().min(1).max(3).optional(),
      weapon_name: z.string().optional(),
      body_part: z.string().optional(),
      armor_name: z.string().optional(),
      shield_name: z.string().optional(),
      ...wearFields,
    },
    async (a) => {
      const results: ToolResult[] = [];
      if (a.weapon_name !== undefined || a.weapon_slot !== undefined) {
        results.push(await runOp(server, "equip_weapon", { character_id: a.character_id, slot: a.weapon_slot, weapon_name: a.weapon_name }, { names: { slot: "weapon_slot" } }));
      }
      if (a.armor_name !== undefined || a.body_part !== undefined || a.shield_name !== undefined) {
        results.push(await runOp(server, "equip_armor", { character_id: a.character_id, body_part: a.body_part, armor_name: a.armor_name, shield_name: a.shield_name }));
      }
      results.push(...(await wearOps(server, a.character_id, a)));
      return combine(results);
    },
    WRITE,
  );
  passthrough(server, "spend_xp", WRITE);
  passthrough(server, "update_relationships", WRITE);
  exposeTool(
    server,
    "set_locks",
    "Lock character build steps. As the player: pass the steps to lock (race_class, then attributes, then abilities; locking is one-way). As the campaign's DM: also pass campaign_id to lock or unlock (true/false) any step.",
    {
      character_id: characterId,
      campaign_id: campaignId.optional().describe("Only as the DM"),
      race_class: z.boolean().optional(),
      attributes: z.boolean().optional(),
      abilities: z.boolean().optional(),
    },
    async (a) => {
      if (a.campaign_id !== undefined) {
        return runOp(server, "set_character_locks", {
          campaign_id: a.campaign_id,
          character_id: a.character_id,
          race_class_locked: a.race_class,
          attributes_locked: a.attributes,
          abilities_locked: a.abilities,
        }, { names: { race_class_locked: "race_class", attributes_locked: "attributes", abilities_locked: "abilities" } });
      }
      const steps = ([["race_class", "raceClass"], ["attributes", "attributes"], ["abilities", "abilities"]] as const)
        .filter(([key]) => a[key] === true)
        .map(([, step]) => step);
      const results: ToolResult[] = [];
      for (const step of steps) results.push(await runOp(server, "lock_character_step", { character_id: a.character_id, step }));
      return combine(results);
    },
    WRITE,
  );
}

/** Registers the tools of a profile. The operations must be defined first. */
export function registerFacadeTools(server: McpServer, profile: Profile): void {
  registerOrientation(server, profile);
  registerLookup(server);
  registerPlay(server, profile);
  if (profile === "full") {
    registerPrep(server);
    registerCharacterBuild(server);
  }
}
