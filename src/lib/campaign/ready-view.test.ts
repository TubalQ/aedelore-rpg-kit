import { describe, expect, it } from "vitest";
import { readyStashCard } from "./ready-view";

describe("readyStashCard", () => {
  it("reads an NPC's name, role and description", () => {
    const card = readyStashCard({ id: 3, kind: "npc", data: { name: "Mira", role: "Smed", description: "Tyst." } });
    expect(card).toMatchObject({ id: 3, kind: "npc", name: "Mira", role: "Smed", description: "Tyst.", equipment: null, enemy: null });
  });

  it("reads equipment and enemies with their schemas", () => {
    const eq = readyStashCard({ id: 1, kind: "equipment", data: { name: "Svärd", type: "weapon", damage: "1d8" } });
    expect(eq.equipment?.damage).toBe("1d8");
    const foe = readyStashCard({ id: 2, kind: "enemy", data: { name: "Varg", role: "Jägare", maxHp: 12 } });
    expect(foe.enemy?.maxHp).toBe(12);
    expect(foe.role).toBe("Jägare");
  });

  it("gives empty text for fields that are missing or not text", () => {
    const card = readyStashCard({ id: 4, kind: "place", data: { name: 7 } });
    expect(card.name).toBe("");
    expect(card.description).toBe("");
  });
});
