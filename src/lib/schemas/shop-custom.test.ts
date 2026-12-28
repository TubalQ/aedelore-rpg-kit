import { describe, expect, it } from "vitest";
import { DmShopSchema, SHOP_DM_NAME_MAX, ShopActionSchema, StashShopSchema, buyDmName, dmRepairSlot, dmRepairSlotId } from "./shop";

// The requests of the custom shop: a purchase of one DM item, the DM's
// partial edit of an item's place in the shop, and opening the custom shop.

describe("the custom shop's requests", () => {
  it("buys one DM item, with no quantity and nothing else", () => {
    expect(ShopActionSchema.safeParse({ action: "buyDm", stashId: 4, name: "Ringen", expected: 100 }).success).toBe(true);
    expect(ShopActionSchema.safeParse({ action: "buyDm", stashId: 4, name: "Ringen", expected: 100, quantity: 2 }).success).toBe(false);
    expect(ShopActionSchema.safeParse({ action: "buyDm", stashId: 0, name: "Ringen", expected: 100 }).success).toBe(false);
    expect(ShopActionSchema.safeParse({ action: "buy", kind: "equipment", name: "Ringen", quantity: 1, expected: 100 }).success).toBe(false);
  });

  it("takes any stash name a DM item has, as buyDmName echoes it: long, padded or blank", () => {
    const long = "x".repeat(250);
    expect(buyDmName(long)).toBe("x".repeat(SHOP_DM_NAME_MAX));
    expect(buyDmName("  Ringen  ")).toBe("Ringen");
    expect(buyDmName("   ")).toBe("");
    expect(buyDmName(`${"y".repeat(SHOP_DM_NAME_MAX - 1)} z`)).toBe("y".repeat(SHOP_DM_NAME_MAX - 1));
    for (const name of [long, "  Ringen  ", "   ", `${"y".repeat(SHOP_DM_NAME_MAX - 1)} z`]) {
      expect(ShopActionSchema.safeParse({ action: "buyDm", stashId: 4, name: buyDmName(name), expected: 100 }).success, name).toBe(true);
    }
    expect(ShopActionSchema.safeParse({ action: "buyDm", stashId: 4, name: long, expected: 100 }).success).toBe(false);
  });

  it("takes a partial, strict edit of price, stock and tick", () => {
    expect(StashShopSchema.parse({ price: " 10 gp " })).toEqual({ price: "10 gp" });
    expect(StashShopSchema.parse({ price: "" })).toEqual({ price: null });
    expect(StashShopSchema.parse({ price: null, included: false })).toEqual({ price: null, included: false });
    expect(StashShopSchema.parse({ stock: 0 })).toEqual({ stock: 0 });
    expect(StashShopSchema.parse({ stock: 999 })).toEqual({ stock: 999 });
    for (const stock of [-1, 1000, 1.5]) expect(StashShopSchema.safeParse({ stock }).success).toBe(false);
    expect(StashShopSchema.safeParse({}).success).toBe(false);
    expect(StashShopSchema.safeParse({ stock: 1, extra: true }).success).toBe(false);
    expect(StashShopSchema.safeParse({ price: "x".repeat(41) }).success).toBe(false);
  });

  it("opens the custom shop", () => {
    expect(DmShopSchema.parse({ action: "open", size: "custom" })).toEqual({ action: "open", size: "custom" });
  });

  it("names a DM item's repair slot by its stash entry, apart from body parts and the shield", () => {
    expect(dmRepairSlotId(dmRepairSlot(12))).toBe(12);
    for (const slot of ["head", "shield", "stash:", "stash:0", "stash:1x", "stash:-3"]) expect(dmRepairSlotId(slot)).toBeNull();
  });
});
