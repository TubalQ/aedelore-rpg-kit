import { afterEach, describe, expect, it, vi } from "vitest";
import { LOCALES, type Locale } from "@/lib/schemas/preferences";
import { textLocale, translate } from "./index";
import { setUiOverrides, type UiTextOverrides } from "./overrides";
import { TRANSLATION_KEYS } from "./translation-keys";
import { clientDictionary } from "./client-dictionary";
import { en } from "./en";
import { es } from "./es";

// The browser bundles no dictionary: the root layout sends the
// reader's, with the English texts of the keys that language lacks. With only
// that, translate and textLocale must answer in the browser exactly as on the
// server, or the first browser render would not match the server's. Spanish
// lacks some texts here, as a language does until it is fully translated.

vi.mock("./es", async (original) => {
  const { es } = await original<typeof import("./es")>();
  return { es: Object.fromEntries(Object.entries(es).filter((_, i) => i % 3 !== 0)) };
});

const missingInEs = TRANSLATION_KEYS.filter((key) => !Object.hasOwn(es, key));
const OVERRIDES: UiTextOverrides = {
  es: { "common.save": "Guardar ya" },
  en: { [missingInEs[1]]: "The site's own English" },
  sv: { "common.cancel": "Låt bli" },
};

/** Every key's text and language in `locale`, as this context's i18n gives them. */
function answers(i18n: Pick<typeof import("./index"), "translate" | "textLocale">, locale: Locale): [string, Locale][] {
  return TRANSLATION_KEYS.map((key) => [i18n.translate(key, locale, { name: "N", count: 2 }), i18n.textLocale(key, locale)]);
}

/** The i18n of a browser that was sent `served`: no bundled dictionary, the same overrides. */
async function browserI18n(...served: Locale[]): Promise<typeof import("./index")> {
  vi.resetModules();
  vi.doMock("@/lib/i18n/dictionaries", () => ({ BUNDLED_DICTIONARIES: {} }));
  const holder = await import("./dictionary-holder");
  (await import("./overrides")).setUiOverrides(OVERRIDES);
  for (const locale of served) holder.registerDictionary(clientDictionary(locale));
  return import("./index");
}

afterEach(() => {
  vi.doUnmock("@/lib/i18n/dictionaries");
  setUiOverrides({});
});

describe("a language's dictionary in the browser", () => {
  it("gives every key the server's text and language, in every language", async () => {
    expect(missingInEs.length).toBeGreaterThan(100);
    setUiOverrides(OVERRIDES);
    for (const locale of LOCALES) {
      const server = answers({ translate, textLocale }, locale);
      expect(answers(await browserI18n(locale), locale)).toEqual(server);
    }
  });

  it("sends the English texts only for the keys a language lacks", () => {
    const { texts, base } = clientDictionary("es");
    expect(Object.keys(base).sort()).toEqual([...missingInEs].sort());
    for (const key of missingInEs) expect(base[key]).toBe(en[key]);
    expect(Object.keys(texts).some((key) => Object.hasOwn(base, key))).toBe(false);
    expect(clientDictionary("sv").base).toEqual({});
    expect(clientDictionary("en").base).toEqual({});
  });

  it("reads a language it has not loaded yet as the one the server sent", async () => {
    // Nothing bundled, nothing sent: the browser has no text at all.
    expect((await browserI18n()).translate("wiki.next", "sv")).toBe("wiki.next");
    const browser = await browserI18n("sv");
    expect(browser.translate("wiki.next", "es")).toBe("Nästa");
    expect(browser.textLocale("wiki.next", "es")).toBe("sv");
    expect(browser.translate("wiki.next", "en")).toBe("Nästa");
  });

  it("names the version of the dictionaries, the same for every language", () => {
    const versions = new Set(LOCALES.map((locale) => clientDictionary(locale).version));
    expect(versions.size).toBe(1);
    expect([...versions][0]).toMatch(/^[0-9a-f]{16}$/);
  });
});
