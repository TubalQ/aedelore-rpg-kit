import { afterEach, describe, expect, it } from "vitest";
import { ApiError, UNREADABLE_ERROR } from "./client";
import { API_ERRORS, apiErrorBody } from "./error-codes";
import { errorMessage, loadErrorMessage } from "./error-message";
import { sv } from "@/lib/i18n/sv";
import { en } from "@/lib/i18n/en";
import { getSystem, setSystem } from "@/systems/runtime";
import { useLocaleStore } from "@/stores/locale-store";

// the API sends a code, the page shows it in the player's language.

afterEach(() => useLocaleStore.setState({ locale: "en" }));

describe("coded API errors", () => {
  it("has a Swedish and an English text for every code", () => {
    for (const code of Object.keys(API_ERRORS)) {
      expect(sv).toHaveProperty(`apiError.${code}`);
      expect(en).toHaveProperty(`apiError.${code}`);
    }
  });

  it("has no text for a code that no longer exists", () => {
    const orphans = (dict: Record<string, string>) =>
      Object.keys(dict).filter((key) => key.startsWith("apiError.") && !Object.hasOwn(API_ERRORS, key.slice("apiError.".length)));
    expect(orphans(sv)).toEqual([]);
    expect(orphans(en)).toEqual([]);
  });

  it("sends English text with the code and its params", () => {
    expect(apiErrorBody("nameTaken", { name: "Mira" })).toEqual({
      error: 'There is already a character called "Mira" in the campaign.',
      code: "nameTaken",
      params: { name: "Mira" },
    });
  });

  it("shows the code in the player's language, and plain errors as they came", () => {
    const coded = new ApiError(400, apiErrorBody("excludedFromCampaign"));
    useLocaleStore.setState({ locale: "sv" });
    expect(errorMessage(coded)).toBe("DM:n har uteslutit dig ur kampanjen.");
    useLocaleStore.setState({ locale: "en" });
    expect(errorMessage(coded)).toBe("The DM has excluded you from this campaign.");
    expect(errorMessage(new ApiError(400, { error: "Validation failed" }))).toBe("Validation failed");
  });

  it("names the refused field, and keeps the English text the MCP reads", () => {
    const coded = new ApiError(400, apiErrorBody("invalidField", { field: "amount" }, { fieldErrors: { amount: ["Too small"] } }));
    expect(coded.data.error).toBe("Validation failed");
    useLocaleStore.setState({ locale: "sv" });
    expect(errorMessage(coded)).toBe('Fältet "amount" har ett värde som inte går att spara.');
    useLocaleStore.setState({ locale: "en" });
    expect(errorMessage(coded)).toBe('The field "amount" has a value that cannot be saved.');
  });

  it("shows an answer without a JSON body, such as a proxy's error page, in the player's language", () => {
    useLocaleStore.setState({ locale: "sv" });
    expect(errorMessage(new ApiError(502, { error: UNREADABLE_ERROR }))).toBe(sv["error.requestFailed"]);
    expect(errorMessage(new ApiError(401, apiErrorBody("unauthorized")))).toBe(sv["apiError.unauthorized"]);
  });

  it("names a full wear sort by its label in the player's language", () => {
    const coded = new ApiError(400, apiErrorBody("wearSlotFull", { slot: "Necklace", slotSv: "Halsband", limit: 1 }));
    useLocaleStore.setState({ locale: "sv" });
    expect(errorMessage(coded)).toContain('"Halsband"');
    useLocaleStore.setState({ locale: "en" });
    expect(errorMessage(coded)).toContain('"Necklace"');
    expect(coded.data?.error).toContain('"Necklace"');
  });

  it("names the game's words in a further language, found by the English one", () => {
    const before = getSystem();
    setSystem({ ...before, texts: { potions: { es: { "Healing potion": "Poción" } }, classes: { es: { Mage: "Maga", Warrior: "Guerrera" } }, attributes: { es: { Strength: "Fuerza" } } } });
    const potion = new ApiError(400, apiErrorBody("potionNotForClass", { potion: "Healing potion", potionSv: "Läkedryck", classes: "Mage, Druid, Warrior", classesSv: "Magiker, Druid, Krigare" }));
    const field = new ApiError(400, apiErrorBody("creationOverCap", { field: "Strength", fieldSv: "Styrka", value: 5, cap: 3 }));
    // A word the API does not send in Swedish too is no word of the game's: a name somebody typed.
    const typed = new ApiError(400, apiErrorBody("invalidField", { field: "Strength" }));
    useLocaleStore.setState({ locale: "es" });
    expect(errorMessage(potion)).toContain("Poción");
    expect(errorMessage(potion)).toContain("Maga, Druid, Guerrera");
    expect(errorMessage(field)).toMatch(/[«"]Fuerza[»"]/);
    expect(errorMessage(typed)).toMatch(/[«"]Strength[»"]/);
    useLocaleStore.setState({ locale: "sv" });
    expect(errorMessage(potion)).toContain("Magiker, Druid, Krigare");
    useLocaleStore.setState({ locale: "en" });
    expect(errorMessage(potion)).toContain("Mage, Druid, Warrior");
    setSystem(before);
  });
});

describe("loadErrorMessage", () => {
  it("is the not-found text for a 404, and the load error with the error in the player's language otherwise", () => {
    useLocaleStore.setState({ locale: "sv" });
    expect(loadErrorMessage(new ApiError(404, { error: "Campaign not found" }), "campaign.loadError", "campaign.notFound")).toBe("Kampanjen hittades inte.");
    expect(loadErrorMessage(new ApiError(400, apiErrorBody("notCampaignMember")), "campaign.loadError", "campaign.notFound")).toBe(
      `Kunde inte ladda kampanj: ${sv["apiError.notCampaignMember"]}`,
    );
    useLocaleStore.setState({ locale: "en" });
    expect(loadErrorMessage(new TypeError("Failed to fetch"), "campaign.loadPartyError", "campaign.notFound")).toBe("Could not load party: The request failed.");
  });
});
