import { describe, expect, it } from "vitest";
import { LOCALES } from "@/lib/schemas/preferences";
import { BASE_LOCALE, LOCALE_INFO, languageName } from "./locales";

describe("the languages' record", () => {
  it.each(LOCALES)("gives %s a tag the runtime formats dates in, and an address of its own unless it is the base", (id) => {
    const { tag, prefix } = LOCALE_INFO[id];
    expect(new Intl.DateTimeFormat(tag).resolvedOptions().locale).toBe(tag);
    expect(prefix).toBe(id === BASE_LOCALE ? "" : `/${id}`);
  });

  it("names a language in the reader's", () => {
    expect([languageName("sv", "sv"), languageName("en", "sv"), languageName("es", "sv")]).toEqual(["Svenska", "Engelska", "Spanska"]);
    expect([languageName("sv", "en"), languageName("en", "en"), languageName("es", "en")]).toEqual(["Swedish", "English", "Spanish"]);
    expect(languageName("es", "es")).toBe(LOCALE_INFO.es.label);
  });
});
