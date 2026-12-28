import { and, asc, desc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { campaignItems, campaignPlayers, campaigns, campaignShopHaggles, campaignShopLog, campaignShopStock, characters } from "@/lib/db/schema";
import { CodedHttpError } from "@/lib/api/http-error";
import { potionError } from "@/lib/api/rules-check";
import {
  findOwnCharacter,
  lockCampaignAndOwn,
  lockOwnCharacter,
  mergeCharacterData,
  requireInCampaign,
  type Conn,
  type Tx,
} from "@/lib/db/queries/character-actions";
import { loadDmShopItems, loadDmShopSources, lockStashEntryForShop } from "@/lib/db/queries/stash";
import { CharacterDataSchema } from "@/lib/schemas/character";
import { StashEquipmentSchema } from "@/lib/schemas/stash";
import {
  SHIELD_SLOT,
  SHOP_LOG_KEEP,
  dmRepairSlotId,
  type DmShop,
  type ShopAction,
  type ShopHaggle,
  type ShopHaggleResult,
  type ShopLogAction,
  type ShopLogKind,
  type ShopSize,
  type ShopMerchant,
  type ShopState,
  type StashShop,
  type StashShopInput,
} from "@/lib/schemas/shop";
import type { ShopRules } from "@/systems/types";
import { getRules } from "@/lib/domain/rules";
import { isCatalogSize, pay, purseValue, receive, shopRules, shopVisitRules, type Purse } from "@/lib/domain/shop";
import { STEAL_DIE, resolveSteal } from "@/lib/domain/steal";
import type { DieRoller } from "@/lib/domain/dice";
import { getAttributeTotal } from "@/lib/domain/bonus-calc";
import { planBuy, planRepair, stockOffers, stockUnitPrice, type ShopOffer, type StockRow } from "@/lib/character/shop";
import { planShopStock, type RandomInt } from "@/lib/character/shop-stock";
import { dmBase, dmBuyPrice, heldStashIds, planBuyDm } from "@/lib/character/shop-dm";
import { planSell, type NotSellable } from "@/lib/character/shop-sell";
import { startingGearLocked } from "@/lib/character/starting-gear";
import { dataOf, rowsOf } from "@/lib/character/raw-data";
import { offerLabel } from "@/lib/character/shop-labels";

// The DM's shop. The campaign's DM opens it (a size of the game's catalog,
// or the custom shop of the DM's own equipment) and closes it; while it is
// open, the owner of a character in the campaign buys and repairs, paid from
// the character's purse, and sells owned gear from the pack, paid into it.
// A catalog size is a visit: its stock, prices and merchant are rolled once
// when the DM opens it, changes its size or rolls again (planShopStock), and
// stored (campaign_shop_stock), so every page, the quote and the purchase
// read the same; a purchase takes from the stored stock. A character may
// haggle once per visit (campaign_shop_haggles).
// The prices are lib/character/shop.ts's and shop-dm.ts's, computed again
// here under the locks: the page sends the price it showed, and anything else
// is refused (shopPriceChanged), so a player is never charged what they did
// not see. The locks follow LOCK ORDER (character-actions.ts): the campaign
// FOR SHARE, so a close by the DM (an UPDATE of the row) waits for a purchase
// under way and the purchase charges in the size the DM set, then the
// character. A purchase from the custom shop locks the stash entry before
// both (shopBuyDm), so the last one in stock goes to one buyer. Each
// purchase, repair and sale goes in campaign_shop_log, the DM's log, which
// keeps the newest SHOP_LOG_KEEP lines per campaign; the DM can clear it
// (clearShopLog).

export type { ShopState };

/** The visit's stock rows of the campaign, in their stored order. */
export async function loadStock(conn: Conn, campaignId: number, visit: number): Promise<(StockRow & { id: number })[]> {
  return conn
    .select({
      id: campaignShopStock.id,
      kind: campaignShopStock.kind,
      name: campaignShopStock.name,
      group: campaignShopStock.itemGroup,
      listBase: campaignShopStock.listBase,
      base: campaignShopStock.base,
      stock: campaignShopStock.stock,
      deal: campaignShopStock.deal,
    })
    .from(campaignShopStock)
    .where(and(eq(campaignShopStock.campaignId, campaignId), eq(campaignShopStock.visit, visit)))
    .orderBy(asc(campaignShopStock.sortOrder), asc(campaignShopStock.id));
}

/** The visit's merchant: the rules' entry, named as the DM renamed them for the visit; null when there is none or the entry is gone. */
export function merchantOf(shop: ShopRules | null, id: string | null, name: string | null): ShopMerchant | null {
  const entry = shop && id ? shopVisitRules(shop).merchants.find((m) => m.id === id) : undefined;
  if (!entry) return null;
  return { id: entry.id, name: name ?? entry.name, race: entry.race, lineEn: entry.lineEn, lineSv: entry.lineSv };
}

/** The visit's haggles: every one for the DM (`userId` null), else those of the user's characters (with `characterId`, that one's), oldest first. No DC. */
export async function loadHaggles(conn: Conn, campaignId: number, visit: number, userId: string | null, characterId?: number): Promise<ShopHaggle[]> {
  return conn
    .select({
      characterId: campaignShopHaggles.characterId,
      character: characters.name,
      natural: campaignShopHaggles.natural,
      total: campaignShopHaggles.total,
      success: campaignShopHaggles.success,
      percent: campaignShopHaggles.percent,
    })
    .from(campaignShopHaggles)
    .innerJoin(characters, eq(characters.id, campaignShopHaggles.characterId))
    .where(
      and(
        eq(campaignShopHaggles.campaignId, campaignId),
        eq(campaignShopHaggles.visit, visit),
        userId === null ? undefined : eq(characters.userId, userId),
        characterId === undefined ? undefined : eq(campaignShopHaggles.characterId, characterId),
      ),
    )
    .orderBy(asc(campaignShopHaggles.createdAt), asc(campaignShopHaggles.id));
}

type ShopRow = { size: ShopSize | null; visit: number; merchantId: string | null; merchantName: string | null; dm: string };

/**
 * The state a page reads for an open or closed shop. The custom shop
 * carries what it offers; `held` carries the caller's priced DM items in the
 * campaign (their repair's price), only when there are any. Prices of items
 * the DM has not ticked reach a player only for items their characters hold.
 * A catalog size carries its visit: the stored stock as the game's data
 * still sells it (every class's potions), its merchant, and its haggles.
 */
async function shopStateFor(conn: Conn, campaignId: number, row: ShopRow, userId: string): Promise<ShopState> {
  const { size } = row;
  if (size === null) return { size: null };
  const state: ShopState = { size };
  if (size === "custom") state.items = await loadDmShopItems(conn, campaignId);
  const shop = shopRules(getRules());
  if (isCatalogSize(size)) {
    const [rows, haggles] = await Promise.all([loadStock(conn, campaignId, row.visit), loadHaggles(conn, campaignId, row.visit, row.dm === userId ? null : userId)]);
    state.visit = row.visit;
    state.stock = shop ? stockOffers(rows, size, shop) : [];
    state.merchant = merchantOf(shop, row.merchantId, row.merchantName);
    state.haggles = haggles;
  }
  const own = await conn
    .select({ data: characters.data })
    .from(characters)
    .where(and(eq(characters.campaignId, campaignId), eq(characters.userId, userId), isNull(characters.deletedAt)));
  const ids = own.flatMap((c) => heldStashIds(dataOf(c.data)));
  const held = await loadDmShopSources(conn, campaignId, ids);
  if (held.length > 0) state.held = held;
  return state;
}

const shopColumns = {
  size: campaigns.shopSize,
  visit: campaigns.shopVisit,
  merchantId: campaigns.shopMerchantId,
  merchantName: campaigns.shopMerchantName,
  dm: campaigns.userId,
};

/** The shop's state for the campaign's DM and players; null for anyone else or a campaign in the trash. */
export async function getShopState(campaignId: number, userId: string): Promise<ShopState | null> {
  const [row] = await db
    .select(shopColumns)
    .from(campaigns)
    .where(and(eq(campaigns.id, campaignId), isNull(campaigns.deletedAt)));
  if (!row) return null;
  if (row.dm !== userId) {
    const [member] = await db
      .select({ userId: campaignPlayers.userId })
      .from(campaignPlayers)
      .where(and(eq(campaignPlayers.campaignId, campaignId), eq(campaignPlayers.userId, userId)));
    if (!member) return null;
  }
  return shopStateFor(db, campaignId, { ...row, size: row.size ?? null }, userId);
}

/**
 * The DM opens a shop of a size (the custom shop too, even with nothing
 * ticked yet), closes it, rolls the open catalog shop's stock again, or
 * renames the visit's merchant, and gets the whole state back. Opening (a
 * size already open too), a change of size and a new roll start a new
 * visit, in one transaction: the campaign row (which waits for a purchase
 * under way, LOCK ORDER step 3) gets the size, the next visit and the
 * merchant, and the old stock is replaced by the new roll (planShopStock
 * with `rand`); a custom shop or a closed one has no stock. Null when the
 * user is not the campaign's DM. 409 shopNoRules when the game has no shop;
 * 409 shopClosed for a new roll or a merchant's name while no catalog size
 * is open.
 */
export async function dmSetShop(campaignId: number, dmUserId: string, input: DmShop, rand: RandomInt): Promise<ShopState | null> {
  const shop = shopRules(getRules());
  if (input.action !== "close" && !shop) throw new CodedHttpError(409, "shopNoRules");
  return db.transaction(async (tx) => {
    const mine = and(eq(campaigns.id, campaignId), eq(campaigns.userId, dmUserId), isNull(campaigns.deletedAt));
    const [current] = await tx.select({ ...shopColumns, catalogStatus: campaigns.catalogStatus }).from(campaigns).where(mine).for("update");
    if (!current) return null;
    // A ready campaign is never played: no shop opens in it.
    if (current.catalogStatus) throw new CodedHttpError(409, "campaignInCatalog");
    if (input.action === "merchant") {
      if (!isCatalogSize(current.size)) throw new CodedHttpError(409, "shopClosed");
      const [row] = await tx.update(campaigns).set({ shopMerchantName: input.name }).where(mine).returning(shopColumns);
      return shopStateFor(tx, campaignId, { ...row, size: row.size ?? null }, dmUserId);
    }
    const size = input.action === "open" ? input.size : input.action === "reroll" ? (current.size ?? null) : null;
    if (input.action === "reroll" && !isCatalogSize(size)) throw new CodedHttpError(409, "shopClosed");
    const roll = shop && isCatalogSize(size) ? planShopStock(size, shop, rand) : null;
    const [row] = await tx
      .update(campaigns)
      .set({
        shopSize: size,
        shopVisit: sql`${campaigns.shopVisit} + 1`,
        shopMerchantId: roll?.merchant?.id ?? null,
        shopMerchantName: null,
      })
      .where(mine)
      .returning(shopColumns);
    await tx.delete(campaignShopStock).where(eq(campaignShopStock.campaignId, campaignId));
    if (roll && roll.rows.length > 0) {
      await tx.insert(campaignShopStock).values(
        roll.rows.map((r) => ({
          campaignId,
          visit: row.visit,
          kind: r.kind,
          name: r.name,
          itemGroup: r.group,
          listBase: r.listBase,
          base: r.base,
          stock: r.stock,
          deal: r.deal,
          sortOrder: r.sortOrder,
        })),
      );
    }
    // The haggles of earlier visits no longer change a price: the log keeps the newest of them.
    await trimHaggles(tx, campaignId, row.visit);
    return shopStateFor(tx, campaignId, { ...row, size: row.size ?? null }, dmUserId);
  });
}

/** The haggles of the campaign's earlier visits down to the newest SHOP_LOG_KEEP; the current visit's all stay (they hold its once-each). */
async function trimHaggles(tx: Tx, campaignId: number, visit: number): Promise<void> {
  await tx.execute(sql`
    DELETE FROM ${campaignShopHaggles} WHERE ${campaignShopHaggles.campaignId} = ${campaignId} AND ${campaignShopHaggles.visit} < ${visit}
      AND ${campaignShopHaggles.id} NOT IN (
        SELECT ${campaignShopHaggles.id} FROM ${campaignShopHaggles} WHERE ${campaignShopHaggles.campaignId} = ${campaignId}
        ORDER BY ${campaignShopHaggles.createdAt} DESC, ${campaignShopHaggles.id} DESC LIMIT ${SHOP_LOG_KEEP}
      )`);
}

/** What a purchase, repair or sale did: what it cost (or, a sale, earned) in copper and the purse after it. */
export type ShopResult = { spent: number; earned?: number; purse: Purse };

type LogLine = { action: ShopLogAction; kind: ShopLogKind; itemName: string; quantity: number; price: number };

export { SHOP_LOG_KEEP };

/** The campaign's log down to its newest SHOP_LOG_KEEP lines. */
async function trimShopLog(tx: Tx, campaignId: number): Promise<void> {
  await tx.execute(sql`
    DELETE FROM ${campaignShopLog} WHERE ${campaignShopLog.campaignId} = ${campaignId} AND ${campaignShopLog.id} NOT IN (
      SELECT ${campaignShopLog.id} FROM ${campaignShopLog} WHERE ${campaignShopLog.campaignId} = ${campaignId}
      ORDER BY ${campaignShopLog.createdAt} DESC, ${campaignShopLog.id} DESC LIMIT ${SHOP_LOG_KEEP}
    )`);
}

/** A sale the shop does not make, as the error the player reads. */
function sellRefusal(reason: NotSellable | "notHeld", name: string): CodedHttpError {
  if (reason === "notHeld") return new CodedHttpError(404, "itemNotHeld");
  if (reason === "freePick") return new CodedHttpError(409, "shopSellFreePick");
  if (reason === "startingGear") return new CodedHttpError(409, "shopSellStartingGear");
  return new CodedHttpError(409, "shopNotSellable", { item: name.slice(0, 200) });
}

/** What an action settles: the data patch, the price, the log lines, and whether the money is paid or received. */
type Settlement = { patch: Record<string, unknown>; price: number; lines: LogLine[]; money: "pay" | "receive" };

/**
 * The shared tail of every shop action, under the locks: the purse checked
 * and changed (shopTooPoor, shopPurseFull, or for a sale shopSellPurseFull),
 * then `reserve` (a custom-shop purchase takes its stock there), the patch
 * and the purse merged into the character (413 accountOverBudget rolls it all
 * back), and the log lines written and trimmed.
 */
async function settle(
  tx: Tx,
  characterId: number,
  campaignId: number,
  data: { gold: number; silver: number; copper: number },
  shop: ShopRules,
  s: Settlement,
  reserve?: () => Promise<void>,
): Promise<ShopResult> {
  const held = { gold: data.gold, silver: data.silver, copper: data.copper };
  const cap = getRules().gold.max;
  let purse: Purse | null;
  if (s.money === "receive") {
    purse = receive(held, s.price, shop, cap);
    if (!purse) throw new CodedHttpError(409, "shopSellPurseFull");
  } else {
    if (purseValue(held, shop) < s.price) throw new CodedHttpError(409, "shopTooPoor");
    purse = pay(held, s.price, shop, cap);
    // Worth enough, but the change would take a coin past the purse's cap.
    if (!purse) throw new CodedHttpError(409, "shopPurseFull");
  }
  if (reserve) await reserve();
  await mergeCharacterData(tx, characterId, { ...s.patch, ...purse });
  await tx.insert(campaignShopLog).values(s.lines.map((l) => ({ ...l, itemName: l.itemName.slice(0, 200), campaignId, characterId })));
  await trimShopLog(tx, campaignId);
  return s.money === "receive" ? { spent: 0, earned: s.price, purse } : { spent: s.price, purse };
}

/** The refusal of an item this shop does not sell, named in both languages. */
function unavailable(item: string): CodedHttpError {
  const name = item.slice(0, 200);
  return new CodedHttpError(409, "shopItemUnavailable", { item: name, itemSv: name });
}

/**
 * A purchase, a repair or a sale by the owner of `characterId`, paid from or
 * into its purse. Throws CodedHttpError: 404 notFound when it is not the
 * caller's live character, 409 shopNotInCampaign outside a live campaign,
 * 409 shopClosed when the campaign's shop is not open, 409
 * shopItemUnavailable when this shop does not sell it to this character (the
 * custom shop sells no catalog item, a catalog shop no DM item), 409
 * shopNothingToRepair, 409 shopPriceChanged when the price is not the one the
 * page showed, 409 shopTooPoor, 409 shopPotionFull, 400 potionNotForClass as
 * a save gives it (the stock leaves such a potion out, so it is
 * shopItemUnavailable first), and 413 accountOverBudget. A purchase in a
 * catalog size buys from the visit's stored stock at the visit's price
 * (stockUnitPrice, with the character's haggle): 409 shopItemUnavailable
 * when it is not on the shelf this visit (or the game's data no longer sells
 * it), 409 shopOutOfStock when fewer are left than asked for. A sale: 404
 * itemNotHeld when the pack row is gone, changed or holds fewer, 409
 * shopSellFreePick, 409 shopSellStartingGear (while the race and class step
 * is open), 409 shopNotSellable (no base gear, or no price), and 409
 * shopSellPurseFull when the money cannot be carried. A purchase from the
 * custom shop: see shopBuyDm. Nothing is written unless all of it is.
 */
export async function shopAction(characterId: number, userId: string, action: Exclude<ShopAction, { action: "haggle" }>): Promise<ShopResult> {
  const shop = shopRules(getRules());
  return db.transaction(async (tx) => {
    if (action.action === "buyDm") return shopBuyDm(tx, characterId, userId, action, shop);
    const { own, campaign } = await lockOwnCharacter(tx, characterId, userId, { campaign: "shopNotInCampaign", campaignLock: "share" });
    const campaignId = campaign.id;
    // Only after the owner is known: anyone else gets 404, whatever the rules.
    if (!shop) throw new CodedHttpError(409, "shopClosed");
    const size = campaign.shopSize ?? null;
    if (size === null) throw new CodedHttpError(409, "shopClosed");
    const data = CharacterDataSchema.parse(own.data);

    let settlement: Settlement;
    if (action.action === "sell") {
      // The pack from the stored rows read under the lock, as for a give.
      const plan = planSell(rowsOf(own.data, "inventory"), action, action.quantity, data, shop, startingGearLocked(own));
      if (!plan.ok) throw sellRefusal(plan.reason, plan.reason === "notHeld" ? "" : plan.name);
      if (plan.total !== action.expected) throw new CodedHttpError(409, "shopPriceChanged");
      const lines: LogLine[] = [{ action: "sell", kind: plan.quote.kind, itemName: plan.quote.name, quantity: action.quantity, price: plan.total }];
      settlement = { patch: plan.patch, price: plan.total, lines, money: "receive" };
    } else if (action.action === "buy") {
      const named = { kind: action.kind, name: action.name };
      const refused = () => new CodedHttpError(409, "shopItemUnavailable", { item: offerLabel(named, "en"), itemSv: offerLabel(named, "sv") });
      // The custom shop sells only the DM's equipment.
      if (!isCatalogSize(size)) throw refused();
      const group = action.kind === "armor" ? (action.group ?? "") : "";
      // The visit's row, read under the campaign's FOR SHARE: the visit cannot change until commit.
      const [row] = await tx
        .select({
          id: campaignShopStock.id,
          kind: campaignShopStock.kind,
          name: campaignShopStock.name,
          group: campaignShopStock.itemGroup,
          listBase: campaignShopStock.listBase,
          base: campaignShopStock.base,
          stock: campaignShopStock.stock,
          deal: campaignShopStock.deal,
        })
        .from(campaignShopStock)
        .where(
          and(
            eq(campaignShopStock.campaignId, campaignId),
            eq(campaignShopStock.visit, campaign.shopVisit),
            eq(campaignShopStock.kind, action.kind),
            eq(campaignShopStock.itemGroup, group),
            eq(campaignShopStock.name, action.name),
          ),
        );
      // Not on the shelf this visit, no longer in the game's data or without a price, or a potion the class does not have.
      const [stocked] = row ? stockOffers([row], size, shop, data.class) : [];
      if (!row || !stocked) throw refused();
      const label = { item: offerLabel(named, "en").slice(0, 200), itemSv: offerLabel(named, "sv").slice(0, 200) };
      if (row.stock < action.quantity) throw new CodedHttpError(409, "shopOutOfStock", label);
      const haggle = await visitHaggle(tx, campaignId, characterId, campaign.shopVisit);
      const price = stockUnitPrice(stocked, data, shop, haggle) * action.quantity;
      if (price !== action.expected) throw new CodedHttpError(409, "shopPriceChanged");
      const offer: ShopOffer = { kind: stocked.kind, name: stocked.name, group: stocked.group, base: stocked.base, detail: stocked.detail };
      // The pack from the stored rows read under the lock, not the parsed ones.
      const plan = planBuy(data, own.data.inventory, offer, action.quantity);
      if (!plan.ok) {
        const { refused: why } = plan;
        if (why.reason === "potion_over_max") throw new CodedHttpError(409, "shopPotionFull", { potion: why.potion, potionSv: why.potionSv, max: why.max });
        throw potionError(why);
      }
      // A potion's id: the log names it in the reader's language.
      const lines: LogLine[] = [{ action: "buy", kind: offer.kind, itemName: offer.name, quantity: action.quantity, price }];
      return settle(tx, characterId, campaignId, data, shop, { patch: plan.patch, price, lines, money: "pay" }, async () => {
        // The row's lock is taken here, after the character's (LOCK ORDER
        // step 5): two buyers of the last ones queue on it, and the second
        // reads the committed stock after the wait and takes nothing.
        const taken = await tx
          .update(campaignShopStock)
          .set({ stock: sql`${campaignShopStock.stock} - ${action.quantity}` })
          .where(and(eq(campaignShopStock.id, row.id), gte(campaignShopStock.stock, action.quantity)))
          .returning({ id: campaignShopStock.id });
        if (taken.length === 0) throw new CodedHttpError(409, "shopOutOfStock", label);
      });
    } else {
      // The DM items the character holds, priced from their stash entries in this campaign.
      const sources = await loadDmShopSources(tx, campaignId, heldStashIds(own.data));
      const plan = planRepair(data, action.slots, shop, sources, own.data.dmEquipment);
      if (!plan) throw new CodedHttpError(409, "shopNothingToRepair");
      if (plan.total !== action.expected) throw new CodedHttpError(409, "shopPriceChanged");
      const lines: LogLine[] = plan.repaired.map((r) => ({
        action: "repair",
        kind: dmRepairSlotId(r.slot) !== null ? "equipment" : r.slot === SHIELD_SLOT ? "shield" : "armor",
        itemName: r.name,
        quantity: 1,
        price: r.price,
      }));
      settlement = { patch: plan.patch, price: plan.total, lines, money: "pay" };
    }
    return settle(tx, characterId, campaignId, data, shop, settlement);
  });
}

/** The percent the character's haggle in the visit puts on its purchases; 0 without one. */
async function visitHaggle(conn: Conn, campaignId: number, characterId: number, visit: number): Promise<number> {
  const [row] = await conn
    .select({ percent: campaignShopHaggles.percent })
    .from(campaignShopHaggles)
    .where(and(eq(campaignShopHaggles.campaignId, campaignId), eq(campaignShopHaggles.characterId, characterId), eq(campaignShopHaggles.visit, visit)));
  return row?.percent ?? 0;
}

/**
 * The owner of `characterId` haggles in the open catalog shop of its
 * campaign: 1D20 (`roll`) + the character's total of the rules' haggle skill
 * against the rules' DC, counted as a theft's roll (resolveSteal: a natural
 * 20 always succeeds, a natural 1 always fails). Success makes the visit's
 * purchases the haggle's percent cheaper, failure its failPercent dearer.
 * Once per character and visit. The answer never holds the DC. Throws
 * CodedHttpError: 404 notFound when it is not the caller's live character,
 * 409 shopNotInCampaign, 409 shopClosed when no small, medium or large shop
 * is open, and 409 shopAlreadyHaggled.
 */
export async function shopHaggle(characterId: number, userId: string, roll: DieRoller): Promise<ShopHaggleResult> {
  const shop = shopRules(getRules());
  return db.transaction(async (tx) => {
    const { own, campaign } = await lockOwnCharacter(tx, characterId, userId, { campaign: "shopNotInCampaign", campaignLock: "share" });
    if (!shop || !isCatalogSize(campaign.shopSize)) throw new CodedHttpError(409, "shopClosed");
    const rules = shopVisitRules(shop).haggle;
    const data = CharacterDataSchema.parse(own.data);
    const result = resolveSteal(roll(STEAL_DIE), getAttributeTotal(rules.skill, data), 0, rules.dc);
    const percent = result.success ? -rules.percent : rules.failPercent;
    // The campaign is held FOR SHARE: the visit stays until commit. The
    // unique key keeps it to one haggle, also for two at once.
    const [saved] = await tx
      .insert(campaignShopHaggles)
      .values({ campaignId: campaign.id, characterId, visit: campaign.shopVisit, ...result, dc: rules.dc, percent })
      .onConflictDoNothing()
      .returning({ id: campaignShopHaggles.id });
    if (!saved) throw new CodedHttpError(409, "shopAlreadyHaggled");
    return { ...result, percent };
  });
}

/**
 * A purchase of one DM item from the custom shop. The stash entry is locked
 * first (LOCK ORDER step 1), then the campaign FOR SHARE and the character,
 * so two buyers of the last one queue on the entry: the second reads the
 * committed stock after the wait and is refused (shopOutOfStock). Throws
 * CodedHttpError: 404 notFound when it is not the caller's live character,
 * 409 shopNotInCampaign, 409 shopClosed, 409 shopItemUnavailable when the
 * shop is not the custom shop or the item is gone, not ticked or has no
 * price, 409 shopOutOfStock, 409 shopAlreadyHeld (one of each per
 * character), 409 shopPriceChanged, 409 shopTooPoor, 409 shopPurseFull and
 * 413 accountOverBudget.
 */
async function shopBuyDm(
  tx: Tx,
  characterId: number,
  userId: string,
  action: Extract<ShopAction, { action: "buyDm" }>,
  shop: ShopRules | null,
): Promise<ShopResult> {
  // Anyone but the owner gets 404 here, before any lock.
  const found = requireInCampaign(await findOwnCharacter(tx, characterId, userId), "shopNotInCampaign");
  const entry = await lockStashEntryForShop(tx, found.campaignId, action.stashId);
  // A character that moved meanwhile is refused here; the entry locked above was its old campaign's.
  const { own, campaign } = await lockCampaignAndOwn(tx, found, userId, { campaign: "shopNotInCampaign", campaignLock: "share" });
  if (!shop || !campaign.shopSize) throw new CodedHttpError(409, "shopClosed");
  // A refusal before the entry is known to be on offer names it with the
  // client's own text: the stash is the DM's, and an entry not offered must
  // not tell a player its name.
  if (campaign.shopSize !== "custom") throw unavailable(action.name);
  const content = entry ? StashEquipmentSchema.safeParse(entry.data) : null;
  const base = entry ? dmBase(entry.price, shop) : null;
  if (!entry || !entry.included || base === null || !content?.success) throw unavailable(action.name);
  const name = content.data.name;
  if (entry.stock < 1) throw new CodedHttpError(409, "shopOutOfStock", { item: name.slice(0, 200), itemSv: name.slice(0, 200) });
  const plan = planBuyDm(own.data, entry.id, content.data);
  if (!plan.ok) throw new CodedHttpError(409, "shopAlreadyHeld", { item: name.slice(0, 200), itemSv: name.slice(0, 200) });
  const data = CharacterDataSchema.parse(own.data);
  const price = dmBuyPrice({ base }, data, shop);
  if (price !== action.expected) throw new CodedHttpError(409, "shopPriceChanged");
  const lines: LogLine[] = [{ action: "buy", kind: "equipment", itemName: name, quantity: 1, price }];
  return settle(tx, characterId, campaign.id, data, shop, { patch: plan.patch, price, lines, money: "pay" }, async () => {
    // Under the entry's lock this always finds the stock read above; the
    // guard and the table's CHECK stay as the last word on it.
    const taken = await tx
      .update(campaignItems)
      .set({ shopStock: sql`${campaignItems.shopStock} - 1` })
      .where(and(eq(campaignItems.id, entry.id), gte(campaignItems.shopStock, 1)))
      .returning({ id: campaignItems.id });
    if (taken.length === 0) throw new CodedHttpError(409, "shopOutOfStock", { item: name.slice(0, 200), itemSv: name.slice(0, 200) });
  });
}

/**
 * The DM sets a stash item's price, stock and tick in the custom shop, in
 * one transaction that locks only the entry (LOCK ORDER step 1), so it works
 * while the shop is open. Only what is sent changes: a price edit never
 * writes an old stock back, and a stock is the DM's "how many now". The
 * entry's updated_at stays: these are not its content, and a purchase's stock
 * change should not read as an edit. Null when the user is not the
 * campaign's DM or the entry is gone or no equipment. Throws 409 shopNoRules
 * when the game has no shop, 400 shopPriceInvalid when the price does not
 * parse to at least 1 cp, and 400 shopNeedsPrice for a tick without a price.
 */
export async function setStashShop(campaignId: number, stashId: number, dmUserId: string, input: StashShopInput): Promise<StashShop | null> {
  const shop = shopRules(getRules());
  if (!shop) throw new CodedHttpError(409, "shopNoRules");
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ kind: campaignItems.kind, price: campaignItems.shopPrice, stock: campaignItems.shopStock, included: campaignItems.shopIncluded })
      .from(campaignItems)
      .innerJoin(campaigns, and(eq(campaigns.id, campaignItems.campaignId), eq(campaigns.userId, dmUserId), isNull(campaigns.deletedAt)))
      .where(and(eq(campaignItems.id, stashId), eq(campaignItems.campaignId, campaignId)))
      .for("no key update", { of: campaignItems });
    if (!row || row.kind !== "equipment") return null;
    const next: StashShop = {
      price: input.price !== undefined ? input.price : row.price,
      stock: input.stock ?? row.stock,
      included: input.included ?? row.included,
    };
    if (input.price != null && dmBase(input.price, shop) === null) throw new CodedHttpError(400, "shopPriceInvalid");
    if (next.included && next.price === null) throw new CodedHttpError(400, "shopNeedsPrice");
    if (next.included && dmBase(next.price, shop) === null) throw new CodedHttpError(400, "shopPriceInvalid");
    const set: Partial<typeof campaignItems.$inferInsert> = {};
    if (input.price !== undefined) set.shopPrice = input.price;
    if (input.stock !== undefined) set.shopStock = input.stock;
    if (input.included !== undefined) set.shopIncluded = input.included;
    const [saved] = await tx
      .update(campaignItems)
      .set(set)
      .where(eq(campaignItems.id, stashId))
      .returning({ price: campaignItems.shopPrice, stock: campaignItems.shopStock, included: campaignItems.shopIncluded });
    return saved ?? null;
  });
}

/** The lines the DM's log shows: all it keeps. */
export const SHOP_LOG_LIMIT = SHOP_LOG_KEEP;

/** One line of the DM's shop log. `price` is in copper. */
export interface ShopLogEntry {
  id: number;
  at: string;
  character: string;
  action: ShopLogAction;
  kind: ShopLogKind;
  /** The item's name; a potion's id. */
  itemName: string;
  quantity: number;
  price: number;
}

/** The campaign's latest purchases, repairs and sales, newest first, for its DM; null when the user is not its DM. */
export async function getShopLog(campaignId: number, dmUserId: string): Promise<ShopLogEntry[] | null> {
  const [campaign] = await db
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(and(eq(campaigns.id, campaignId), eq(campaigns.userId, dmUserId), isNull(campaigns.deletedAt)));
  if (!campaign) return null;
  const rows = await db
    .select({
      id: campaignShopLog.id,
      at: campaignShopLog.createdAt,
      character: characters.name,
      action: campaignShopLog.action,
      kind: campaignShopLog.kind,
      itemName: campaignShopLog.itemName,
      quantity: campaignShopLog.quantity,
      price: campaignShopLog.price,
    })
    .from(campaignShopLog)
    .innerJoin(characters, eq(characters.id, campaignShopLog.characterId))
    .where(eq(campaignShopLog.campaignId, campaignId))
    .orderBy(desc(campaignShopLog.createdAt), desc(campaignShopLog.id))
    .limit(SHOP_LOG_LIMIT);
  return rows.map((r) => ({ ...r, at: r.at.toISOString() }));
}

/** A haggle in the DM's shop log: who, in which visit, whether it worked and the percent it put on the visit's purchases. */
export interface ShopHaggleLogEntry {
  id: number;
  at: string;
  character: string;
  visit: number;
  success: boolean;
  percent: number;
}

/** The campaign's latest haggles, newest first, for its DM (the current visit's and the newest of earlier ones); null when the user is not its DM. */
export async function getShopHaggleLog(campaignId: number, dmUserId: string): Promise<ShopHaggleLogEntry[] | null> {
  const [campaign] = await db
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(and(eq(campaigns.id, campaignId), eq(campaigns.userId, dmUserId), isNull(campaigns.deletedAt)));
  if (!campaign) return null;
  const rows = await db
    .select({
      id: campaignShopHaggles.id,
      at: campaignShopHaggles.createdAt,
      character: characters.name,
      visit: campaignShopHaggles.visit,
      success: campaignShopHaggles.success,
      percent: campaignShopHaggles.percent,
    })
    .from(campaignShopHaggles)
    .innerJoin(characters, eq(characters.id, campaignShopHaggles.characterId))
    .where(eq(campaignShopHaggles.campaignId, campaignId))
    .orderBy(desc(campaignShopHaggles.createdAt), desc(campaignShopHaggles.id))
    .limit(SHOP_LOG_LIMIT);
  return rows.map((r) => ({ ...r, at: r.at.toISOString() }));
}

/**
 * The DM clears the campaign's shop log, and the haggles of earlier visits
 * with it: the number of lines removed, or null when the user is not its DM.
 * The current visit's haggles stay: they hold its once-each.
 */
export async function clearShopLog(campaignId: number, dmUserId: string): Promise<number | null> {
  return db.transaction(async (tx) => {
    const [campaign] = await tx
      .select({ id: campaigns.id, visit: campaigns.shopVisit })
      .from(campaigns)
      .where(and(eq(campaigns.id, campaignId), eq(campaigns.userId, dmUserId), isNull(campaigns.deletedAt)));
    if (!campaign) return null;
    const removed = await tx.delete(campaignShopLog).where(eq(campaignShopLog.campaignId, campaignId)).returning({ id: campaignShopLog.id });
    const haggles = await tx
      .delete(campaignShopHaggles)
      .where(and(eq(campaignShopHaggles.campaignId, campaignId), lt(campaignShopHaggles.visit, campaign.visit)))
      .returning({ id: campaignShopHaggles.id });
    return removed.length + haggles.length;
  });
}
