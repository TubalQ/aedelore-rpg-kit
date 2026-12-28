import { describe, expect, it } from "vitest";
import { DEFAULT_SELL_PERCENT, FULL_REPAIR_PERCENT, formatPrice, parsePrice, pay, purseValue, receive, repairPercent, repairPrice, sellPercent, sellPrice, sellReduction, soldIn, toCoins, unitPrice, worthinessPercent } from "./shop";
import type { ShopRules } from "@/systems/types";

const SHOP: ShopRules = { silverPerGold: 100, copperPerSilver: 100, discountFrom: 7, discountPercent: 10, surchargeBelow: 0, surchargePercent: 25 };
const purse = (gold: number, silver: number, copper: number) => ({ gold, silver, copper });

describe("parsePrice", () => {
  it("reads the data's prices in copper, 1 gp = 100 sp = 10 000 cp", () => {
    expect(parsePrice("10 gp", SHOP)).toBe(100_000);
    expect(parsePrice("5 sp", SHOP)).toBe(500);
    expect(parsePrice("4 cp", SHOP)).toBe(4);
    expect(parsePrice("1 gp 5 sp", SHOP)).toBe(10_500);
    expect(parsePrice("1 gold", SHOP)).toBe(10_000);
    expect(parsePrice(" 12 SP ", SHOP)).toBe(1_200);
  });

  it("is null for no price and for text that is no price", () => {
    for (const cost of [undefined, "", "-", "10", "10 platinum", "gp 10", "1.5 gp"]) expect(parsePrice(cost, SHOP)).toBeNull();
  });
});

describe("coins", () => {
  it("writes an amount in the fewest coins", () => {
    expect(toCoins(10_504, SHOP)).toEqual(purse(1, 5, 4));
    expect(formatPrice(10_504, SHOP)).toBe("1 gp 5 sp 4 cp");
    expect(formatPrice(500, SHOP)).toBe("5 sp");
    expect(formatPrice(0, SHOP)).toBe("0 cp");
  });

  it("counts a purse's worth", () => {
    expect(purseValue(purse(2, 3, 4), SHOP)).toBe(20_304);
  });
});

describe("prices", () => {
  it("applies Worthiness: cheaper from 7, dearer below 0", () => {
    expect(worthinessPercent(7, SHOP)).toBe(-10);
    expect(worthinessPercent(6, SHOP)).toBe(0);
    expect(worthinessPercent(0, SHOP)).toBe(0);
    expect(worthinessPercent(-1, SHOP)).toBe(25);
  });

  it("rounds a changed price up to a whole copper", () => {
    expect(unitPrice(4, -10)).toBe(4);
    expect(unitPrice(4, 25)).toBe(5);
    expect(unitPrice(100_000, -10)).toBe(90_000);
  });

  it("prices a repair by the HP lost, rounded up, and nothing for a whole piece", () => {
    expect(repairPrice(1_000, 0, 5, 10)).toBe(500);
    expect(repairPrice(1_000, 0, 0, 3)).toBe(1_000);
    expect(repairPrice(10, 0, 2, 3)).toBe(4);
    expect(repairPrice(1_000, 25, 5, 10)).toBe(625);
    expect(repairPrice(1_000, 0, 10, 10)).toBe(0);
    expect(repairPrice(1_000, 0, 0, 0)).toBe(0);
  });

  it("prices a repair at the rules' share of the price, rounded up to a whole copper", () => {
    expect(repairPrice(1_000, 0, 5, 10, 50)).toBe(250);
    expect(repairPrice(1_000, 0, 0, 3, 50)).toBe(500);
    expect(repairPrice(10, 0, 2, 3, 50)).toBe(2);
    expect(repairPrice(1_000, 25, 5, 10, 50)).toBe(313);
    expect(repairPrice(1_000, 0, 5, 10, 0)).toBe(0);
    expect(repairPrice(1_000, 0, 5, 10, FULL_REPAIR_PERCENT)).toBe(repairPrice(1_000, 0, 5, 10));
    // Chain Gloves, 25 gp, at HP 2 of 8, half price, no Worthiness change: 25 * 6/8 * 0.5 = 9.375 gp.
    const gloves = repairPrice(parsePrice("25 gp", SHOP)!, 0, 2, 8, 50);
    expect(gloves).toBe(93_750);
    expect(formatPrice(gloves, SHOP)).toBe("9 gp 37 sp 50 cp");
    // A price too large for a plain product of numbers still comes out exact.
    expect(repairPrice(9_000_000_000_000, 0, 0, 3, 50)).toBe(4_500_000_000_000);
  });

  it("prices a repair of HP stored as a fraction instead of throwing (the schema does not insist on whole HP)", () => {
    // 25 gp at HP 2.5 of 8, half price: 25 * 5.5/8 * 0.5 = 8.59375 gp.
    expect(repairPrice(250_000, 0, 2.5, 8, 50)).toBe(85_938);
    expect(repairPrice(250_000, 0, 2.5, 8)).toBe(171_875);
    // A fractional full HP: 25 gp at HP 2 of 7.5, the whole price: 25 * 5.5/7.5 gp, rounded up.
    expect(repairPrice(250_000, 0, 2, 7.5)).toBe(183_334);
    expect(repairPrice(250_000, 0, 8.5, 8.5, 50)).toBe(0);
    expect(repairPrice(250_000, 0, 2, Number.NaN, 50)).toBe(0);
  });

  it("reads the repair share from the rules, and the whole price for rules without it", () => {
    expect(repairPercent(SHOP)).toBe(100);
    expect(repairPercent({ ...SHOP, repairPercent: 50 })).toBe(50);
    expect(repairPercent({ ...SHOP, repairPercent: 0 })).toBe(0);
  });

  it("sells a tier in its size and up; no tier is large, never is never", () => {
    expect(soldIn("small", "small")).toBe(true);
    expect(soldIn("medium", "small")).toBe(false);
    expect(soldIn("medium", "large")).toBe(true);
    expect(soldIn(undefined, "medium")).toBe(false);
    expect(soldIn(undefined, "large")).toBe(true);
    expect(soldIn("never", "large")).toBe(false);
  });
});

describe("pay", () => {
  it("takes the price from the coins that cover it", () => {
    expect(pay(purse(3, 50, 50), 10_505, SHOP)).toEqual(purse(2, 45, 45));
  });

  it("breaks a gold for silver change: 5 sp from 1 gp leaves 95 sp", () => {
    expect(pay(purse(1, 0, 0), 500, SHOP)).toEqual(purse(0, 95, 0));
  });

  it("breaks down two steps: 5 cp from 1 gp leaves 99 sp 95 cp", () => {
    expect(pay(purse(1, 0, 0), 5, SHOP)).toEqual(purse(0, 99, 95));
  });

  it("pays gold it lacks with lower coins", () => {
    expect(pay(purse(0, 150, 0), 10_000, SHOP)).toEqual(purse(0, 50, 0));
    expect(pay(purse(0, 0, 10_000), 10_000, SHOP)).toEqual(purse(0, 0, 0));
    expect(pay(purse(0, 3, 500), 500, SHOP)).toEqual(purse(0, 0, 300));
  });

  it("pays exactly with the coins held before it breaks one", () => {
    expect(pay(purse(1, 0, 500), 100, SHOP)).toEqual(purse(1, 0, 400));
    expect(pay(purse(1, 3, 0), 250, SHOP)).toEqual(purse(1, 0, 50));
    expect(pay(purse(1, 2, 30), 250, SHOP)).toEqual(purse(0, 99, 80));
  });

  it("carries change past the cap up into the next coin", () => {
    // 1 gp breaks into 98 sp 50 cp of change; copper 150 is past a cap of 120.
    expect(pay(purse(1, 0, 100), 150, SHOP, 120)).toEqual(purse(0, 99, 50));
    expect(pay(purse(9_999, 9_999, 9_999), 1, SHOP, 9_999)).toEqual(purse(9_999, 9_999, 9_998));
  });

  it("refuses when the purse is worth less, and pays the exact worth to nothing", () => {
    expect(pay(purse(0, 99, 99), 10_000, SHOP)).toBeNull();
    expect(pay(purse(1, 0, 0), 10_000, SHOP)).toEqual(purse(0, 0, 0));
  });

  it("keeps the purse's worth: it falls by the price exactly", () => {
    const cases: [ReturnType<typeof purse>, number][] = [[purse(5, 7, 3), 12_345], [purse(0, 120, 7), 3_456], [purse(2, 0, 1_000), 20_999]];
    for (const [p, price] of cases) {
      const after = pay(p, price, SHOP);
      expect(after).not.toBeNull();
      expect(purseValue(after!, SHOP)).toBe(purseValue(p, SHOP) - price);
      expect(Math.min(after!.gold, after!.silver, after!.copper)).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("selling", () => {
  it("pays the rules' share of the price for an item in full condition, rounded down to a whole copper", () => {
    // A Club, 1 sp: half is 50 cp.
    expect(sellPrice(100, 50, 0, null, null)).toBe(50);
    // 3 cp at half is 1.5: 1 cp.
    expect(sellPrice(3, 50, 0, null, null)).toBe(1);
    expect(sellPrice(1, 50, 0, null, null)).toBe(0);
    expect(sellPrice(100, 100, 0, null, null)).toBe(100);
  });

  it("pays for armor and shields by the HP they have left over their full HP", () => {
    // Chain Gloves, 25 gp, at HP 3 of 8: 250 000 × 50% × 3/8 = 46 875 cp.
    expect(sellPrice(250_000, 50, 0, 3, 8)).toBe(46_875);
    // Leather Cap, 5 sp, at HP 1 of 2: 125 cp; whole, 250.
    expect(sellPrice(500, 50, 0, 1, 2)).toBe(125);
    expect(sellPrice(500, 50, 0, 2, 2)).toBe(250);
    // Broken: nothing. HP above full counts as full, below 0 as 0.
    expect(sellPrice(500, 50, 0, 0, 2)).toBe(0);
    expect(sellPrice(500, 50, 0, 9, 2)).toBe(250);
    expect(sellPrice(500, 50, 0, -3, 2)).toBe(0);
    // 7 cp × 50% × 1/3 = 1.17: 1 cp.
    expect(sellPrice(7, 50, 0, 1, 3)).toBe(1);
  });

  it("pays the surcharge's percent less below the Worthiness that makes prices dearer, and no bonus for a high one", () => {
    expect(sellReduction(-1, SHOP)).toBe(25);
    expect(sellReduction(0, SHOP)).toBe(0);
    expect(sellReduction(7, SHOP)).toBe(0);
    expect(sellReduction(-1, { ...SHOP, surchargePercent: 300 })).toBe(100);
    // 50 cp less 25% is 37.5: 37 cp. Chain Gloves at HP 3 of 8: 35 156.25, so 35 156.
    expect(sellPrice(100, 50, 25, null, null)).toBe(37);
    expect(sellPrice(250_000, 50, 25, 3, 8)).toBe(35_156);
    expect(sellPrice(100, 50, 100, null, null)).toBe(0);
  });

  it("counts HP stored as a fraction as a number instead of throwing", () => {
    expect(sellPrice(1000, 50, 0, 1.5, 3)).toBe(250);
  });

  it("reads the sale share from the rules, and 50 for rules without it", () => {
    expect(sellPercent({ ...SHOP, sellPercent: 40 })).toBe(40);
    expect(sellPercent(SHOP)).toBe(DEFAULT_SELL_PERCENT);
    expect(DEFAULT_SELL_PERCENT).toBe(50);
  });
});

describe("receive", () => {
  it("pays into the purse in the fewest coins", () => {
    expect(receive(purse(1, 2, 3), 10_504, SHOP)).toEqual(purse(2, 7, 7));
    expect(receive(purse(0, 0, 0), 0, SHOP)).toEqual(purse(0, 0, 0));
  });

  it("carries coins past the cap up into the next coin", () => {
    expect(receive(purse(0, 999, 990), 20, SHOP, 999)).toEqual(purse(1, 900, 910));
  });

  it("pays in lower coins when gold is at the cap, and refuses what no coin can hold", () => {
    // Gold full: 1 gp comes as 100 sp.
    expect(receive(purse(999, 0, 0), 10_000, SHOP, 999)).toEqual(purse(999, 100, 0));
    // Gold and silver full: the rest in copper, while it fits.
    expect(receive(purse(999, 999, 0), 500, SHOP, 999)).toEqual(purse(999, 999, 500));
    expect(receive(purse(999, 999, 999), 1, SHOP, 999)).toBeNull();
    expect(receive(purse(999, 999, 900), 10_000, SHOP, 999)).toBeNull();
  });

  it("keeps the purse's worth: it rises by the amount exactly", () => {
    for (const amount of [1, 99, 100, 10_000, 123_456]) {
      const before = purse(3, 40, 50);
      const after = receive(before, amount, SHOP, 999_999);
      expect(after && purseValue(after, SHOP)).toBe(purseValue(before, SHOP) + amount);
    }
  });

  it("refuses an amount that is no whole number of copper", () => {
    expect(receive(purse(0, 0, 0), -1, SHOP)).toBeNull();
    expect(receive(purse(0, 0, 0), 1.5, SHOP)).toBeNull();
  });
});
