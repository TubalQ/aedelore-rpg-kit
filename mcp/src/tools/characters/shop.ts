import type { TokenRef } from "../../auth/token-ref.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ApiClient, ApiError } from "../../api/client.js";
import * as charactersApi from "../../api/characters.js";
import * as campaignsApi from "../../api/campaigns.js";
import { gameDataIfLoaded, potionLabel } from "../../game-data/loader.js";
import { SHOP_PRICE_TEXT_MAX } from "../../game-data/contracts.js";
import { safeTool } from "../safe-tool.js";
import { CODE_HINTS } from "../error-hints.js";
import { asArray, asRecord, text, textError } from "../helpers.js";
import { DM_FIELD, PLAYER_FIELD, dmValue, playerTextInline, playerValue, unframeName } from "../player-text.js";

// The campaign's shop, through the app's shop endpoints, as the sheet's shop
// dialog uses them. The app prices everything (Worthiness, the HP an armor
// piece has left, the sale share): the MCP reads its quote and never works a
// price out. A purchase, a repair or a sale takes two calls: the first says
// the price and pays nothing; the second passes that total as confirm_price
// and is sent with it as the price the player agreed to, so a price that
// changed in between is refused by the app and nothing is paid. A size is
// passed through as the campaign stores it, and each offer and sellable row's
// `request` is sent back unchanged.
//
// An offer from the game's bundled catalog is named as the catalog names it.
// Any other offer (the DM's own items in a custom shop) carries words the DM
// wrote, so its name, group and detail reach the player's AI framed as the
// DM's words. What is not known to be the catalog is framed. The custom
// shop's offers (`dm`) are bought one at a time with their own request
// (buyDm, no quantity), one of each per character, while stock lasts. A
// repair of a held DM item (its slot is "stash:" and the entry's id) names
// the item in the DM's words too.
//
// The DM sets a stash item's price, stock and tick in the custom shop with
// set_shop_item, the stash page's shop fields.
//
// A small, medium or large shop is a visit: the app rolls its shelf (what it
// has, each price a little above or below the list price, how many of each,
// one find of the day) and its merchant when the DM opens it, changes its
// size or rolls it again, and the quote reads that roll. A character may
// haggle once per visit (shop_haggle); the app rolls, keeps the DC to itself
// and puts the result on the visit's prices. The merchant's name is framed as
// the DM's words: the DM can rename the merchant for the visit.

type Quote = Record<string, unknown>;

const records = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : []);

/** The kinds of the bundled catalog, bought with the plain "buy" request. */
const CATALOG_KINDS = new Set(["weapon", "ammunition", "armor", "shield", "potion"]);

/** Whether an offer is the bundled catalog's: a catalog kind, bought with "buy", and not marked as the DM's. */
function isCatalogOffer(o: Record<string, unknown>): boolean {
  return o.dm !== true && CATALOG_KINDS.has(String(o.kind)) && asRecord(o.request ?? {}).action === "buy";
}

/** An offer's name for a line: as the catalog names it, or framed as the DM's words. */
function offerName(o: Record<string, unknown>): string {
  return isCatalogOffer(o) ? String(o.label) : dmValue(DM_FIELD.shopItemName, o.label, "?");
}

/** An offer's group and detail after its kind, framed like its name when the DM wrote them. */
function offerExtras(o: Record<string, unknown>): string {
  const words = (v: unknown) => (isCatalogOffer(o) ? String(v) : dmValue(DM_FIELD.shopItemDetail, v));
  const group = typeof o.groupLabel === "string" && o.groupLabel ? `, ${words(o.groupLabel)}` : "";
  const detail = typeof o.detail === "string" && o.detail ? `, ${words(o.detail)}` : "";
  return `${group}${detail}`;
}

/** An offer's stock and whether it can be bought now; for a visit's catalog offer also the find of the day and its price against the list price. */
function dmState(o: Record<string, unknown>): string {
  if (o.dm !== true) return catalogState(o);
  if (o.held === true) return ", the character already has one (one of each)";
  if (o.soldOut === true) return ", sold out";
  return `${typeof o.stock === "number" ? `, ${o.stock} left` : ""}, one at a time`;
}

/** A visit's catalog offer: the find of the day, the visit's price against the list price, and the stock; "" for a quote without them. */
function catalogState(o: Record<string, unknown>): string {
  const parts: string[] = [];
  if (o.deal === true) parts.push("today's find");
  const list = Number(o.listBase);
  const base = Number(o.base);
  if (list > 0 && base > 0 && base !== list) {
    const off = Math.round((Math.abs(list - base) * 100) / list);
    parts.push(`${off}% ${base < list ? "below" : "above"} the list price here`);
  }
  if (o.soldOut === true) parts.push("sold out this visit");
  else if (typeof o.stock === "number") parts.push(`${o.stock} left`);
  return parts.length ? `, ${parts.join(", ")}` : "";
}

/** The visit's merchant in one line, or "" when there is none. The name is framed: the DM may have written it. */
function merchantLine(m: unknown): string {
  const r = asRecord(m ?? {});
  if (typeof r.name !== "string" || !r.name) return "";
  const race = typeof r.race === "string" && r.race ? ` (${r.race})` : "";
  const line = typeof r.lineEn === "string" && r.lineEn ? `: ${r.lineEn}` : "";
  return `Merchant: ${dmValue(DM_FIELD.shopMerchantName, r.name)}${race}${line}`;
}

/** A haggle's result in words, never with the DC (the app does not send it). */
function haggleText(h: Record<string, unknown>): string {
  const percent = Number(h.percent ?? 0);
  const effect = percent < 0 ? `${Math.abs(percent)}% cheaper` : percent > 0 ? `${percent}% dearer` : "no change";
  return `${h.success === true ? "won" : "lost"} (d20 ${String(h.natural)}, total ${String(h.total)}): this visit's purchases are ${effect}`;
}

/** A repair's item: a held DM item in the DM's words, worn base gear as the sheet's own. */
function repairName(r: Record<string, unknown>): string {
  return r.dm === true || String(r.slot).startsWith(DM_REPAIR_SLOT_PREFIX) ? dmValue(DM_FIELD.dmEquipmentName, r.name, "?") : playerValue(PLAYER_FIELD.armor, r.name, "?");
}

/** The app's prefix of a DM item's repair slot (dmRepairSlot in src/lib/schemas/shop.ts). */
const DM_REPAIR_SLOT_PREFIX = "stash:";

function priced(cp: number, priceText: unknown): string {
  return `${typeof priceText === "string" && priceText ? priceText : `${cp} cp`} (${cp} cp)`;
}

/** A stash item's shop fields in words: "price 5 gp, 2 in stock, offered". */
export function shopFieldsText(fields: Record<string, unknown>): string {
  const price = typeof fields.price === "string" && fields.price ? `price ${fields.price}` : "no price";
  const stock = `${Number(fields.stock ?? 0)} in stock`;
  return `${price}, ${stock}, ${fields.included === true ? "offered" : "not offered"}`;
}

/** What an open custom shop offers, from the shop's state, for the DM. */
function customStock(state: Record<string, unknown>): string {
  const items = records(state.items);
  if (items.length === 0) return "Nothing is offered yet: give stash equipment a price and stock and tick it (shop action set_item).";
  const left = items.filter((i) => Number(i.stock ?? 0) > 0).length;
  return `${items.length} DM item${items.length === 1 ? "" : "s"} offered, ${left} in stock.`;
}

/** A catalog size's visit from the shop's state: the merchant, the shelf and the haggles so far; none for the custom shop. */
function visitLines(state: Record<string, unknown>): string[] {
  if (!Array.isArray(state.stock)) return [];
  const stock = records(state.stock);
  const lines: string[] = [];
  const merchant = merchantLine(state.merchant);
  if (merchant) lines.push(merchant);
  const left = stock.filter((o) => o.soldOut !== true).length;
  const deal = stock.find((o) => o.deal === true);
  lines.push(`Visit ${String(state.visit ?? "?")}: ${stock.length} item${stock.length === 1 ? "" : "s"} on the shelf, ${left} not sold out.${deal ? ` Today's find: ${stockName(deal)}.` : ""}`);
  for (const h of records(state.haggles)) lines.push(`- ${playerValue(PLAYER_FIELD.characterName, h.character, "?")} haggled: ${haggleText(h)}.`);
  return lines;
}

/** A shelf row's name as the catalog names it: a potion by its label. */
function stockName(o: Record<string, unknown>): string {
  const potion = o.kind === "potion" ? (gameDataIfLoaded()?.potions ?? []).find((p) => p.id === o.name) : undefined;
  return potion ? potionLabel(potion) : String(o.name);
}

/** The answer when the shop is closed or the character is in no campaign. */
function closedText(quote: Quote): string | null {
  return quote.size === null || quote.size === undefined ? "The shop is closed: the DM opens it (shop action open). Nothing can be bought, repaired or sold now." : null;
}

/** The quote as a list: purse, offers by kind, repairs and what the shop buys back. */
export function renderQuote(quote: Quote, kind?: string): string {
  const closed = closedText(quote);
  if (closed) return closed;
  const percent = Number(quote.percent ?? 0);
  const lines = [
    `# Shop (size ${String(quote.size)})`,
    `Purse: ${String(quote.purseText ?? "")}.${percent ? ` Worthiness makes buying and repairing ${Math.abs(percent)}% ${percent < 0 ? "cheaper" : "dearer"}.` : ""}`,
  ];
  const merchant = merchantLine(quote.merchant);
  if (merchant) lines.push(merchant);
  if (quote.haggle && typeof quote.haggle === "object") lines.push(`Haggled this visit: ${haggleText(asRecord(quote.haggle))} (the prices below include it).`);
  else if (quote.canHaggle === true) lines.push("The character may haggle once this visit (shop action haggle): a roll that makes the visit's purchases cheaper, or dearer if it fails.");
  const offers = records(quote.offers).filter((o) => !kind || o.kind === kind);
  if (offers.length) {
    lines.push("", "## For sale (shop action buy, item = the key)");
    if (offers.some((o) => o.dm === true)) lines.push("The DM's own items: one of each per character, bought one at a time (no quantity).");
    for (const o of offers) {
      const room = typeof o.room === "number" ? (o.room > 0 ? `, room for ${o.room} more` : ", carries as many as it may") : "";
      const each = o.takesQuantity === false ? "" : " each";
      lines.push(`- ${offerName(o)} (${String(o.kind)}${offerExtras(o)}): ${String(o.unitText)}${each}${room}${dmState(o)} [key: ${String(o.key)}]`);
    }
  } else {
    lines.push("", kind ? `Nothing of kind ${kind} is for sale here.` : "Nothing is for sale here.");
  }
  if (!kind) {
    const repairs = records(quote.repairs);
    if (repairs.length) {
      lines.push("", "## Repairs (shop action repair, slots)");
      for (const r of repairs) lines.push(`- ${String(r.slot)}: ${repairName(r)} HP ${r.hp}/${r.maxHp}, ${String(r.priceText)}`);
      const all = quote.repairAll as Record<string, unknown> | null;
      if (all) lines.push(`All at once: ${String(all.priceText)}.`);
    }
    const sellable = records(quote.sellable);
    if (sellable.length) {
      lines.push("", "## The shop buys (shop action sell, row_id)");
      for (const s of sellable) {
        const hp = typeof s.hp === "number" && typeof s.maxHp === "number" ? `, HP ${s.hp}/${s.maxHp}` : "";
        lines.push(`- ${playerTextInline("inventory.name", String(s.name))} x${s.quantity} (${String(s.baseName)}${hp}): pays ${String(s.unitText)} each [row_id: ${String(s.rowId)}]`);
      }
    }
  }
  return lines.join("\n");
}

/** An offer by its key, else by its English label or name, case aside; a string answer when it is not one. */
export function findOffer(quote: Quote, asked: string): Record<string, unknown> | string {
  const offers = records(quote.offers);
  // A name copied from the catalog with its frame is looked up without it.
  const wanted = unframeName(asked);
  const byKey = offers.find((o) => o.key === wanted);
  if (byKey) return byKey;
  const w = wanted.trim().toLowerCase();
  const found = offers.filter((o) => String(o.label).toLowerCase() === w || String(o.name).toLowerCase() === w);
  if (found.length === 1) return found[0];
  if (found.length > 1) return `More than one offer is called that; pass its key: ${found.map((o) => String(o.key)).join(", ")}.`;
  return "The shop sells no such thing this visit. shop action catalog lists what it sells, with each key.";
}

/**
 * What a confirmation asks of the second call, besides the price: the
 * arguments that make the same trade (`again`, such as "quantity: 2"), and
 * for a trade by the piece the piece's price and the quantity, so a total
 * that fits another quantity is told as that and not as a new price.
 */
interface Confirm {
  again: string;
  unit?: number;
  quantity?: number;
  /** The most one trade takes (the stock left, the room for a potion, the stack). */
  max?: number;
}

/** "call again with quantity: 2, confirm_price: 200" */
function callAgain(c: Confirm, total: number): string {
  return `call again with ${c.again ? `${c.again}, ` : ""}confirm_price: ${total}`;
}

/**
 * A confirmed total that is the price of another quantity of the same piece,
 * one the trade can take: that quantity, else null. A quantity beyond what is
 * left is no answer to give, so such a total is told as a changed price.
 */
function otherQuantity(c: Confirm, confirm: number): number | null {
  if (!c.unit || c.quantity === undefined || confirm <= 0 || confirm % c.unit !== 0) return null;
  const q = confirm / c.unit;
  if (c.max !== undefined && q > c.max) return null;
  return q !== c.quantity ? q : null;
}

/**
 * Nothing sent: the price to confirm, or the refusal when the confirmed one
 * is not the total of this call. `done` is "paid" or "sold" for the refusal.
 */
function confirmFirst(what: (price: string) => string, total: number, totalText: string, confirm: number | undefined, c: Confirm, done = "paid"): string | null {
  const price = priced(total, totalText);
  if (confirm === undefined) return `${what(price)}. Nothing was ${done} yet. Tell the player; to go ahead, ${callAgain(c, total)}.`;
  if (confirm === total) return null;
  const q = otherQuantity(c, confirm);
  if (q !== null) {
    return `${confirm} cp is the total for ${q} at today's price, but this call is for ${c.quantity} (${price}); nothing was ${done}. If the player agreed to ${q}, call again with quantity: ${q}, confirm_price: ${confirm}. For ${c.quantity}, tell the player the total and ${callAgain(c, total)}.`;
  }
  return `The price has changed: ${what(price)}, not ${confirm} cp; nothing was ${done}. Tell the player; to go ahead at this price, ${callAgain(c, total)}.`;
}

/**
 * The app's refusals of a DM item that name it (src/lib/api/error-codes.ts),
 * worded again with the name framed as the DM's words: the app fills in the
 * stash entry's name as it is. A catalog offer's refusal names the catalog's
 * item and passes through as the app words it.
 */
const DM_NAMED_REFUSALS: Record<string, (name: string) => string> = {
  shopOutOfStock: (name) => `There are no more ${name} left. Nothing was paid.`,
  shopAlreadyHeld: (name) => `The character already has ${name}. Nothing was paid.`,
  shopItemUnavailable: (name) => `This shop does not sell ${name}. Nothing was paid.`,
};

/** A refusal of a DM item's purchase that names it, with the name framed; null for any other error. */
function dmRefusal(err: unknown, offer: Record<string, unknown>): string | null {
  if (!(err instanceof ApiError) || !err.code || !Object.hasOwn(DM_NAMED_REFUSALS, err.code)) return null;
  const named = typeof err.params?.item === "string" && err.params.item.trim() ? dmValue(DM_FIELD.shopItemName, err.params.item, "?") : offerName(offer);
  const hint = CODE_HINTS[err.code];
  return `Error (${err.status}, ${err.code}): ${DM_NAMED_REFUSALS[err.code](named)}${hint ? ` ${hint}` : ""}`;
}

function purseAfter(result: Record<string, unknown>): string {
  const p = asRecord(result.purse ?? {});
  return `Purse now: ${p.gold ?? 0} gp, ${p.silver ?? 0} sp, ${p.copper ?? 0} cp.`;
}

async function quoteFor(client: ApiClient, token: TokenRef, characterId: number): Promise<Quote> {
  return asRecord(await charactersApi.getShopQuote(client, token, characterId));
}

const characterId = z.number().int().positive().describe("Character ID");
const confirmPrice = z.number().int().min(0).optional().describe("The total in cp the previous answer gave; without it nothing is paid and the price is said");

export function registerCharacterShopTools(server: McpServer, client: ApiClient, token: TokenRef): void {
  safeTool(
    server,
    "get_shop_status",
    "Whether the campaign's shop is open, and its size; for a small, medium or large shop the visit's merchant, its shelf and the haggles.",
    { campaign_id: z.number().int().positive().describe("Campaign ID") },
    async ({ campaign_id }) => {
      const state = asRecord(await campaignsApi.getShopState(client, token, campaign_id));
      if (state.size === null || state.size === undefined) return text("The shop is closed.");
      const items = Array.isArray(state.items) ? state.items.length : null;
      return text([`The shop is open (size ${String(state.size)}).${items ? ` ${items} DM item${items === 1 ? "" : "s"} on offer.` : ""}`, ...visitLines(state), "shop action catalog lists the prices for a character."].join("\n"));
    },
    { role: "any" },
  );

  safeTool(
    server,
    "get_shop_catalog",
    "What the open shop sells a character, at its prices, what it repairs and what of the pack it buys back.",
    {
      character_id: characterId,
      kind: z.string().min(1).optional().describe("Only offers of this kind (weapon, ammunition, armor, shield, potion; equipment for the DM's items in the custom shop)"),
    },
    async ({ character_id, kind }) => text(renderQuote(await quoteFor(client, token, character_id), kind)),
    { role: "player" },
  );

  safeTool(
    server,
    "shop_buy",
    "Buy from the open shop: the first call says the price, the second with confirm_price pays it. The custom shop's DM items are bought one at a time, one of each.",
    {
      character_id: characterId,
      item: z.string().min(1).describe("The offer's key from the catalog, or its name"),
      quantity: z.number().int().min(1).optional().describe("How many (default 1)"),
      confirm_price: confirmPrice,
    },
    async ({ character_id, item, quantity = 1, confirm_price }) => {
      const quote = await quoteFor(client, token, character_id);
      const closed = closedText(quote);
      if (closed) return textError(closed);
      const offer = findOffer(quote, item);
      if (typeof offer === "string") return textError(`${offer} Nothing was paid.`);
      if (offer.room === 0) return textError(`The character carries as many ${offerName(offer)} as it may. Nothing was paid.`);
      if (offer.dm === true && offer.held === true) return textError(`The character already has ${offerName(offer)}: one of each. Nothing was paid.`);
      if (offer.dm === true && offer.soldOut === true) return textError(`${offerName(offer)} is sold out: the DM restocks it in the stash. Nothing was paid.`);
      if (offer.dm !== true && offer.soldOut === true) return textError(`${offerName(offer)} is sold out this visit: more comes only when the DM rolls the shop again. Nothing was paid.`);
      const max = Number(offer.maxQuantity ?? 1);
      if (quantity > max) return textError(`At most ${max} of ${offerName(offer)} in one purchase. Nothing was paid.`);
      const unit = Number(offer.unit);
      const total = unit * quantity;
      const totalText = quantity === 1 ? String(offer.unitText) : `${quantity} x ${String(offer.unitText)}`;
      const name = offerName(offer);
      // An offer bought one at a time (a DM item) has no other quantity: a
      // different confirmed total is always a changed price.
      const confirm: Confirm = offer.takesQuantity === true ? { again: quantity === 1 ? "" : `quantity: ${quantity}`, unit, quantity, max } : { again: "" };
      const ask = confirmFirst((p) => `${quantity} x ${name} costs ${p}`, total, totalText, confirm_price, confirm);
      if (ask) return confirm_price === undefined ? text(ask) : textError(ask);
      const body = { ...asRecord(offer.request ?? {}), ...(offer.takesQuantity === true ? { quantity } : {}), expected: total };
      let result: Record<string, unknown>;
      try {
        result = asRecord(await charactersApi.shopAction(client, token, character_id, body));
      } catch (err) {
        const refused = offer.dm === true ? dmRefusal(err, offer) : null;
        if (refused) return textError(refused);
        throw err;
      }
      const where = offer.dm === true ? "It is under DM equipment on the sheet, linked to the DM's stash." : "It is on the sheet.";
      return text(`Bought ${quantity} x ${name} for ${total} cp. ${where} ${purseAfter(result)}`);
    },
    { role: "player" },
  );

  safeTool(
    server,
    "shop_haggle",
    "Haggle once per visit at a small, medium or large shop: the app rolls d20 + the haggle skill against a DC it keeps to itself; a win makes the visit's purchases cheaper, a loss dearer.",
    { character_id: characterId },
    async ({ character_id }) => {
      const r = asRecord(await charactersApi.shopAction(client, token, character_id, { action: "haggle" }));
      const roll = `d20 ${String(r.natural)} + ${String(r.skill)}${Number(r.bonus ?? 0) ? ` + ${String(r.bonus)}` : ""} = ${String(r.total)}`;
      return text(`Haggled: ${roll}, ${haggleText(r)}. The catalog's prices include it now; the character haggles again only at the next visit. Never guess or tell a DC.`);
    },
    { role: "player" },
  );

  safeTool(
    server,
    "shop_repair",
    "Repair worn armor, the shield and held DM items with a price at the open shop: the first call says the price, the second with confirm_price pays it.",
    {
      character_id: characterId,
      slots: z.array(z.string().min(1)).min(1).optional().describe('The slots from the catalog\'s repairs (a body part, shield, or "stash:<id>" for a DM item); default all'),
      confirm_price: confirmPrice,
    },
    async ({ character_id, slots, confirm_price }) => {
      const quote = await quoteFor(client, token, character_id);
      const closed = closedText(quote);
      if (closed) return textError(closed);
      const repairs = records(quote.repairs);
      if (repairs.length === 0) return textError("Nothing worn needs a repair. Nothing was paid.");
      const chosen = slots ?? repairs.map((r) => String(r.slot));
      const unknown = chosen.filter((s) => !repairs.some((r) => r.slot === s));
      if (unknown.length) return textError(`No repair for ${unknown.join(", ")}. The repairs: ${repairs.map((r) => String(r.slot)).join(", ")}. Nothing was paid.`);
      const picked = repairs.filter((r) => chosen.includes(String(r.slot)));
      const total = picked.reduce((sum, r) => sum + Number(r.price), 0);
      const all = asRecord(quote.repairAll ?? {});
      const totalText = picked.length === repairs.length && typeof all.priceText === "string" ? all.priceText : picked.map((r) => String(r.priceText)).join(" + ");
      const again = slots ? `slots: ${JSON.stringify(chosen)}` : "";
      const ask = confirmFirst((p) => `Repairing ${chosen.join(", ")} costs ${p}`, total, totalText, confirm_price, { again });
      if (ask) return confirm_price === undefined ? text(ask) : textError(ask);
      const result = asRecord(await charactersApi.shopAction(client, token, character_id, { action: "repair", slots: chosen, expected: total }));
      const names = picked.map((r) => `${String(r.slot)} (${repairName(r)})`).join(", ");
      return text(`Repaired ${names} for ${total} cp: back to full HP. ${purseAfter(result)}`);
    },
    { role: "player" },
  );

  safeTool(
    server,
    "shop_sell",
    "Sell a pack row to the open shop: the first call says what it pays, the second with confirm_price sells.",
    {
      character_id: characterId,
      row_id: z.string().min(1).describe("The row's row_id from the catalog (or the sheet)"),
      quantity: z.number().int().min(1).optional().describe("How many of the stack (default 1)"),
      confirm_price: confirmPrice.describe("The total in cp the previous answer said the shop pays"),
    },
    async ({ character_id, row_id, quantity = 1, confirm_price }) => {
      const quote = await quoteFor(client, token, character_id);
      const closed = closedText(quote);
      if (closed) return textError(closed);
      const row = records(quote.sellable).find((s) => s.rowId === row_id);
      if (!row) return textError("The shop does not buy that row: it buys base gear it prices, never a free pick, and starting gear only once the race and class step is locked. shop action catalog lists what it buys. Nothing was sold.");
      const max = Number(row.maxQuantity ?? 1);
      if (quantity > max) return textError(`The stack holds ${max}. Nothing was sold.`);
      const total = Number(row.unit) * quantity;
      const name = playerTextInline("inventory.name", String(row.name));
      const totalText = quantity === 1 ? String(row.unitText) : `${quantity} x ${String(row.unitText)}`;
      const ask = confirmFirst((p) => `The shop pays ${p} for ${quantity} x ${name}`, total, totalText, confirm_price, { again: quantity === 1 ? "" : `quantity: ${quantity}`, unit: Number(row.unit), quantity, max }, "sold");
      if (ask) return confirm_price === undefined ? text(ask) : textError(ask);
      const body = { ...asRecord(row.request ?? {}), quantity, expected: total };
      const result = asRecord(await charactersApi.shopAction(client, token, character_id, body));
      return text(`Sold ${quantity} x ${name} for ${total} cp. ${purseAfter(result)}`);
    },
    { role: "player" },
  );

  safeTool(
    server,
    "set_shop",
    "Open the campaign's shop at a size, roll a small, medium or large shop's visit again (a new shelf, prices and merchant), rename the visit's merchant, or close it.",
    {
      campaign_id: z.number().int().positive().describe("Campaign ID"),
      action: z.enum(["open", "close", "reroll", "merchant"]),
      size: z.string().min(1).optional().describe("open: the shop's size (small, medium or large in the bundled game, or custom: the DM's own equipment priced and ticked in the stash)"),
      name: z.string().trim().max(100).optional().describe('merchant: the merchant\'s name for this visit, at most 100 characters; "" or left out gives back the name it was rolled with'),
    },
    async ({ campaign_id, action, size, name }) => {
      if (action === "open" && !size) return textError("Pass size to open the shop (small, medium, large or custom). Nothing changed.");
      const body = action === "open" ? { action, size } : action === "merchant" ? { action, name: name ? name : null } : { action };
      const state = asRecord(await campaignsApi.setShop(client, token, campaign_id, body));
      if (!state.size) return text("The shop is closed.");
      const custom = state.size === "custom" ? ` ${customStock(state)}` : "";
      const opened = action === "reroll" ? "The shop is rolled again for a new visit" : action === "merchant" ? "The merchant is renamed for this visit" : "The shop is open";
      return text([`${opened} (size ${String(state.size)}). The players see it on their sheets.${custom}`, ...visitLines(state)].join("\n"));
    },
    { role: "dm" },
  );

  safeTool(
    server,
    "set_shop_item",
    "Set a piece of stash equipment's price, stock and whether the custom shop offers it (the stash page's shop fields). Only what is passed changes; it works while the shop is open.",
    {
      campaign_id: z.number().int().positive().describe("Campaign ID"),
      stash_id: z.number().int().positive().describe("The equipment's stash_id (stash action list)"),
      price: z.string().trim().max(SHOP_PRICE_TEXT_MAX).optional().describe(`The price as the game writes prices ("5 gp", "1 gp 5 sp"), at most ${SHOP_PRICE_TEXT_MAX} characters; "" clears it`),
      stock: z.number().int().min(0).max(999).optional().describe("How many are left now"),
      included: z.boolean().optional().describe("true: the custom shop offers it (it needs a price); false: it does not"),
    },
    async ({ campaign_id, stash_id, price, stock, included }) => {
      if (price === undefined && stock === undefined && included === undefined) return textError("Pass price, stock or included. Nothing changed.");
      const body = { ...(price !== undefined ? { price } : {}), ...(stock !== undefined ? { stock } : {}), ...(included !== undefined ? { included } : {}) };
      const saved = asRecord(await campaignsApi.setStashShop(client, token, campaign_id, stash_id, body));
      return text(`Stash item ${stash_id} in the custom shop: ${shopFieldsText(saved)}.`);
    },
    { role: "dm" },
  );

  safeTool(
    server,
    "get_shop_log",
    "The campaign's shop log: what each character bought, repaired and sold, and for how much, newest first, and the haggles.",
    { campaign_id: z.number().int().positive().describe("Campaign ID") },
    async ({ campaign_id }) => {
      const log = asRecord(await campaignsApi.getShopLog(client, token, campaign_id));
      const entries = asArray(log.entries ?? []);
      const haggles = records(log.haggles).map(
        (h) => `- ${String(h.at)}: ${playerValue(PLAYER_FIELD.characterName, h.character, "?")} haggled in visit ${String(h.visit)} and ${h.success === true ? "won" : "lost"}: ${Math.abs(Number(h.percent ?? 0))}% ${Number(h.percent ?? 0) < 0 ? "cheaper" : "dearer"}`,
      );
      const haggled = haggles.length ? ["", "## Haggles", ...haggles] : [];
      if (entries.length === 0) return text(["Nothing has been bought, repaired or sold in this campaign.", ...haggled].join("\n"));
      const potions = gameDataIfLoaded()?.potions ?? [];
      const lines = entries.map((e) => {
        const potion = e.kind === "potion" ? potions.find((p) => p.id === e.itemName) : undefined;
        const item = potion ? potionLabel(potion) : String(e.itemName ?? "");
        const verb = e.action === "sell" ? "sold" : e.action === "repair" ? "repaired" : "bought";
        const price = typeof e.priceText === "string" ? e.priceText : `${e.price} cp`;
        return `- ${String(e.at)}: ${playerValue(PLAYER_FIELD.characterName, e.character, "?")} ${verb} ${Number(e.quantity ?? 1) > 1 ? `${e.quantity} x ` : ""}${item} for ${price}`;
      });
      return text(["# Shop log", "", ...lines, ...haggled].join("\n"));
    },
    { role: "dm" },
  );
}
