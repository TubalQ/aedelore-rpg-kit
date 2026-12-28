import { beforeEach, describe, expect, it, vi } from "vitest";

// Handing a stash entry to a character goes by the kind table: items and
// equipment reach the character, an NPC is refused with a code.

const give = vi.hoisted(() => ({ item: vi.fn(), equipment: vi.fn() }));
vi.mock("@/lib/api/route-helpers", () => ({ HttpError: Error, parseId: vi.fn(), requireApiUser: vi.fn() }));
vi.mock("@/lib/db/queries/stash", () => ({ getStashEntry: vi.fn(), verifyDmOwnsCampaign: vi.fn() }));
vi.mock("@/lib/db/queries/characters", () => ({ dmGiveItem: give.item, dmGiveEquipment: give.equipment }));

import { giveStashEntry } from "./stash-auth";
import { CodedHttpError } from "./http-error";

describe("giveStashEntry", () => {
  beforeEach(() => {
    give.item.mockReset().mockResolvedValue({ ok: true });
    give.equipment.mockReset().mockResolvedValue({ ok: true });
  });

  it("hands an item and a piece of equipment over with their stash id", async () => {
    await giveStashEntry({ id: 1, kind: "quest", data: { name: "Brev", description: "" } }, 7, "dm", 3);
    expect(give.item).toHaveBeenCalledWith(7, "dm", 3, { name: "Brev", description: "", stashId: 1 });
    await giveStashEntry({ id: 2, kind: "equipment", data: { name: "Svärd", type: "weapon" } }, 7, "dm", 3);
    expect(give.equipment).toHaveBeenCalledWith(7, "dm", 3, { name: "Svärd", type: "weapon", stashId: 2 });
  });

  it("refuses an NPC with the code stashNotGiveable and gives nothing", async () => {
    const refused = giveStashEntry({ id: 3, kind: "npc", data: { name: "Oda" } }, 7, "dm", 3);
    await expect(refused).rejects.toBeInstanceOf(CodedHttpError);
    await expect(refused).rejects.toMatchObject({ status: 400, code: "stashNotGiveable" });
    expect(give.item).not.toHaveBeenCalled();
    expect(give.equipment).not.toHaveBeenCalled();
  });
});
