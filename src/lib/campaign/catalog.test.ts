import { describe, expect, it } from "vitest";
import {
  CATALOG_BLURB_MAX,
  CATALOG_STATUS_LABEL_KEYS,
  catalogBlurb,
  catalogLangFilterHref,
  filterByCatalogLang,
  parseCatalogLangFilter,
} from "./catalog";
import { CATALOG_STATUSES } from "@/lib/schemas/ready-campaign";
import { LOCALES } from "@/lib/schemas/preferences";
import { CATALOG_DEFAULT_LANG, CATALOG_DRAFT } from "@/lib/db/shared-ops.mjs";

describe("catalogBlurb", () => {
  it("is the first paragraph, on one line", () => {
    expect(catalogBlurb("Ett äventyr\ni frosten.\n\nSpoiler: draken.")).toBe("Ett äventyr i frosten.");
  });

  it("is empty without a description", () => {
    expect(catalogBlurb(null)).toBe("");
    expect(catalogBlurb("   ")).toBe("");
  });

  it("cuts a long paragraph on a word boundary with ...", () => {
    const long = Array.from({ length: 100 }, (_, i) => `ord${i}`).join(" ");
    const blurb = catalogBlurb(long);
    expect(blurb.length).toBeLessThanOrEqual(CATALOG_BLURB_MAX);
    expect(blurb.endsWith("...")).toBe(true);
    expect(long.startsWith(blurb.slice(0, -3))).toBe(true);
    expect(long.charAt(blurb.length - 3)).toBe(" ");
  });

  it("cuts a single long word too", () => {
    const blurb = catalogBlurb("x".repeat(400));
    expect(blurb).toBe(`${"x".repeat(CATALOG_BLURB_MAX - 3)}...`);
  });
});

describe("the catalog's names", () => {
  it("names every status", () => {
    expect(Object.keys(CATALOG_STATUS_LABEL_KEYS).sort()).toEqual([...CATALOG_STATUSES].sort());
  });

  it("the admin script writes a status and a language the schema allows", () => {
    expect(CATALOG_STATUSES).toContain(CATALOG_DRAFT);
    expect(LOCALES).toContain(CATALOG_DEFAULT_LANG);
  });
});

describe("the language filter", () => {
  it("is one of the languages from ?lang=, and every language otherwise", () => {
    expect(parseCatalogLangFilter("sv")).toBe("sv");
    expect(parseCatalogLangFilter("en")).toBe("en");
    expect(parseCatalogLangFilter("es")).toBe("es");
    expect(parseCatalogLangFilter(null)).toBeNull();
    expect(parseCatalogLangFilter(undefined)).toBeNull();
    expect(parseCatalogLangFilter("")).toBeNull();
    expect(parseCatalogLangFilter("SV")).toBeNull();
    expect(parseCatalogLangFilter("de")).toBeNull();
    expect(parseCatalogLangFilter(["sv", "en"])).toBeNull();
  });

  it("keeps the campaigns in the language, or all of them without one", () => {
    const list = [
      { id: 1, lang: "sv" as const },
      { id: 2, lang: "en" as const },
      { id: 3, lang: "sv" as const },
    ];
    expect(filterByCatalogLang(list, "sv").map((c) => c.id)).toEqual([1, 3]);
    expect(filterByCatalogLang(list, "en").map((c) => c.id)).toEqual([2]);
    expect(filterByCatalogLang(list, null)).toEqual(list);
  });

  it("puts the choice in the address, and none for every language", () => {
    expect(catalogLangFilterHref("/ready-campaigns", "en")).toBe("/ready-campaigns?lang=en");
    expect(catalogLangFilterHref("/ready-campaigns", null)).toBe("/ready-campaigns");
  });
});
