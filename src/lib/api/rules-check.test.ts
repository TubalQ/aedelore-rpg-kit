import { describe, expect, it } from "vitest";
import { CodedHttpError } from "@/lib/api/http-error";
import { refusedKey } from "@/hooks/useAutosave";
import { ApiError } from "@/lib/api/client";
import { apiErrorBody } from "@/lib/api/error-codes";
import { translate } from "@/lib/i18n";
import { CLASSES } from "@/lib/domain/classes";
import { tClass } from "@/lib/i18n/game-terms";
import type { PotionsDefinition } from "@/lib/domain/potions";
import { assertPotionsWithin, potionError } from "./rules-check";

// The refusals of a potion count: above the cap (potionOverMax) and of a
// potion the class does not have (potionNotForClass). Both
// name the field, so the sheet's autosave drops the potions and saves the rest.

const classes = Object.keys(CLASSES);
const [has, lacks] = classes;
const potions: PotionsDefinition = {
  potions: [
    { id: "elixir", name: "Elixir", labelSv: "Elixir sv", effect: "", start: 0, max: 4, onlyClasses: [has] },
    { id: "shared", name: "Shared", effect: "", start: 1, max: 2 },
  ],
};

const thrown = (fn: () => void): CodedHttpError => {
  try {
    fn();
  } catch (e) {
    if (e instanceof CodedHttpError) return e;
    throw e;
  }
  throw new Error("nothing was thrown");
};

describe("potionError", () => {
  it("refuses a potion the class does not have with the classes in both languages, as a 400 that names the field", () => {
    const e = potionError({ reason: "potion_not_for_class", field: "potions", potion: "Elixir", potionSv: "Elixir sv", classes: [has] });
    expect(e.status).toBe(400);
    expect(e.code).toBe("potionNotForClass");
    expect(e.params).toEqual({
      field: "potions",
      potion: "Elixir",
      potionSv: "Elixir sv",
      classes: tClass(has, "en"),
      classesSv: tClass(has, "sv"),
    });
    expect(e.details).toEqual({ field: "potions", classes: [has] });
    const sent = new ApiError(400, apiErrorBody("potionNotForClass", e.params));
    // The sheet's autosave drops the potions (as for potionOverMax), and the toast says why in the player's language.
    expect(refusedKey(sent)).toBe("potions");
    expect(translate("apiError.potionNotForClass", "en", e.params)).toBe(`Only ${e.params?.classes} can carry Elixir.`);
    expect(translate("apiError.potionNotForClass", "sv", e.params)).toBe(`Elixir sv kan bara bäras av ${e.params?.classesSv}.`);
  });

  it("keeps the cap's refusal as it was", () => {
    const e = potionError({ reason: "potion_over_max", field: "potions", potion: "Elixir", potionSv: "Elixir sv", max: 4 });
    expect([e.status, e.code, e.params, e.details]).toEqual([400, "potionOverMax", { field: "potions", potion: "Elixir", potionSv: "Elixir sv", max: 4 }, { field: "potions", max: 4 }]);
  });
});

describe("assertPotionsWithin (a new character)", () => {
  it.skipIf(!has || !lacks)("refuses a class potion for another class or none, and lets the class that has it start with it", () => {
    expect(thrown(() => assertPotionsWithin({ class: lacks, potions: { elixir: 1 } }, potions)).code).toBe("potionNotForClass");
    expect(thrown(() => assertPotionsWithin({ potions: { elixir: 1 } }, potions)).code).toBe("potionNotForClass");
    expect(() => assertPotionsWithin({ class: has, potions: { elixir: 2, shared: 1 } }, potions)).not.toThrow();
    expect(() => assertPotionsWithin({ class: lacks, potions: { elixir: 0, shared: 2 } }, potions)).not.toThrow();
    expect(thrown(() => assertPotionsWithin({ class: has, potions: { elixir: 5 } }, potions)).code).toBe("potionOverMax");
  });
});
