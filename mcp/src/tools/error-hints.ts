// What to do next when the app refuses a call with one of its error codes
// (src/lib/api/error-codes.ts in the app). The app's own English text says
// what went wrong; the hint says which tool or step helps, so the AI can tell
// the player instead of guessing. A code without a hint shows the app's text
// alone. Only tools both profiles offer are named here.

export const CODE_HINTS: Readonly<Record<string, string>> = {
  // Rests.
  restWaitsForDm: "Tell the player the DM releases the long rest (the DM uses rest action release_long; the sheet says when it is released). A short rest needs no release.",
  restBleeding: "The bleeding must be treated in play (the DM or a healer decides) before the character can rest. Tell the player; do not set bleed yourself to get past this.",
  restTransformed: "Return to normal form first, then rest.",
  restDown: "Tell the player the DM decides what happens to a character at 0 HP; it cannot rest until then. Do not set hp yourself to get past this.",
  restNotInGame: "This game system has no rest rules: set HP and arcana with update_character instead.",
  // Stealing.
  stealBagClosed: "Open a bag first: steal action open with the target.",
  stealBagOpen: "A bag is already open: take one thing (steal action take) or close it (steal action close, which spends the try).",
  stealUsed: "The try comes back after the character's next long rest (rest action long), or when the DM resets it (steal action reset).",
  stealTargetInvalid: "Pick a companion from steal action view: another player's character in the same campaign.",
  stealNoSkill: "The character lacks the skill the rules ask for; it cannot try to steal.",
  stealNotInGame: "This game system has no steal rules.",
  stealNotInCampaign: "Stealing needs a campaign: the character is in none.",
  // Handing over.
  itemNotHeld: "The item has moved: read it again (get_character for the character's own pack, steal action view for an open bag, shop action catalog for a sale) and use what it shows now.",
  giveStartingGearOpen: "Starting gear stays with the character until its race and class step is locked.",
  giveFreePick: "A free pick stays with the character that picked it: it cannot be given, stolen or sold.",
  giveTargetInvalid: "Give to another character in the same campaign: hand_over names them by name or id.",
  giveNotInCampaign: "Handing over needs a campaign: the character is in none.",
  // The shop.
  shopPriceChanged: "Read the price again (shop action catalog) and confirm the new total with confirm_price.",
  shopClosed: "The DM opens the shop (shop action open, DM only); until then nothing is sold.",
  shopItemUnavailable: "That item is not sold here now (not on this visit's shelf, or the DM no longer offers it in the custom shop): pick one from shop action catalog.",
  shopOutOfStock: "Fewer are left than asked for: tell the player, and read what is left (shop action catalog). A small, medium or large shop's stock comes back only when the DM rolls the shop again (shop action reroll); in the custom shop the DM restocks it in the stash (shop action set_item, stock).",
  shopAlreadyHaggled: "The character has haggled in this visit already: the result is in the prices until the DM rolls the shop again or changes its size.",
  shopAlreadyHeld: "The character already has that DM item: the custom shop sells one of each per character.",
  shopPriceInvalid: 'Write the price as the game writes prices, such as "10 gp", "5 sp", "4 cp" or "1 gp 5 sp" (at least 1 cp).',
  shopNeedsPrice: "Give the item a price first (shop action set_item, price), then tick it with included: true.",
  shopTooPoor: "Check the purse (shop action catalog shows it) and buy fewer, or something cheaper.",
  shopPurseFull: "The purse is at its cap for a coin: the change would not fit.",
  shopSellPurseFull: "The purse cannot hold what the sale pays: spend some coins first.",
  shopPotionFull: "The character carries as many of that potion as it may.",
  shopSellFreePick: "A free pick cannot be sold.",
  shopSellStartingGear: "Starting gear can be sold once the race and class step is locked.",
  shopNotSellable: "The shop buys only base gear it prices; this row is not sellable.",
  shopNothingToRepair: "Nothing is damaged: shop action catalog lists what can be repaired.",
  shopNotInCampaign: "The shop belongs to a campaign: the character is in none.",
  shopNoRules: "This game system has no shop rules.",
  // Potions and saves.
  potionOverMax: "Check get_game_data type potions for the most one carries.",
  potionNotForClass: "Only the classes named carry that potion: leave it out.",
  // A retired class or religion.
  retiredClass: "That class is retired: a character that has it keeps it, but no character can choose it. Pick another class from get_game_data type classes.",
  retiredReligion: "That religion is retired: a character that follows it keeps it, but no character can choose it. Pick another religion from get_game_data type religions, or none.",
  // Drinking a potion (use_potion).
  potionNoneLeft: "Tell the player the character has none of that potion left (the sheet shows the counts).",
  potionDown: "Tell the player the DM decides what happens to a character at 0 HP; it cannot drink until then. Do not set hp yourself to get past this.",
  potionTransformed: "Return to normal form first, then drink.",
  potionUnknown: "Pick a potion from get_game_data type potions, by its id or English name.",
  dmOnlyInCampaign: "In a campaign only the DM sets that field (the potion counts, Worthiness): a player drinks with use_potion, and the DM changes the counts. Tell the player; do not retry.",
  notDmOrNotFound: "Only the campaign's DM can do this, and the character must be in that campaign.",
  accountOverBudget: "The account is over its data budget: delete something for good from the trash in the app first.",
  wearSlotFull: "Take something of that sort off first (take_off), then put this on.",
  ownedGearChanged: "Read the character again and redo the change on what it holds now.",
  freeGearChanged: "In a campaign a free pick stays as it is; change only other gear.",
  // Ready campaigns.
  readyCampaignNotFound: "That ready campaign is not published (any more): list the ready campaigns again and pick one from there.",
  tooManyCampaigns: "Tell the player to delete a campaign for good from the trash in the app first; then the import or the new campaign fits.",
  campaignInCatalog: "This campaign is a ready campaign in the admin's catalog: it is never played. Import it to get a campaign to play.",
};

/** The codes whose details name the field the app refused. */
const DETAIL_CODES = new Set(["invalidField", "validationFailed"]);
const MAX_DETAILS = 300;

/** The app's details for a refused field, cut to a readable length; "" for any other code. */
export function detailsText(code: string, details: unknown): string {
  if (!DETAIL_CODES.has(code) || details === undefined || details === null) return "";
  const raw = typeof details === "string" ? details : JSON.stringify(details);
  return raw.length > MAX_DETAILS ? `${raw.slice(0, MAX_DETAILS)}…` : raw;
}
