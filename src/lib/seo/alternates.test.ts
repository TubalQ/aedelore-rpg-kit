import { describe, expect, it } from "vitest";
import { languageAlternates } from "./alternates";

describe("languageAlternates", () => {
  const languages = { en: "/wiki/a", sv: "/sv/wiki/a", es: "/es/wiki/a", "x-default": "/wiki/a" };

  it("gives each language its own canonical and the same set of addresses", () => {
    expect(languageAlternates("/wiki/a", "en")).toEqual({ canonical: "/wiki/a", languages });
    expect(languageAlternates("/wiki/a", "sv")).toEqual({ canonical: "/sv/wiki/a", languages });
    expect(languageAlternates("/wiki/a", "es")).toEqual({ canonical: "/es/wiki/a", languages });
  });

  it("points a language the page is not written in at the English address, and lists only those it is", () => {
    expect(languageAlternates("/wiki/a", "sv", ["en"])).toEqual({ canonical: "/wiki/a" });
    const both = { en: "/wiki/a", sv: "/sv/wiki/a", "x-default": "/wiki/a" };
    expect(languageAlternates("/wiki/a", "es", ["sv", "en"])).toEqual({ canonical: "/wiki/a", languages: both });
    expect(languageAlternates("/wiki/a", "sv", ["sv", "en"])).toEqual({ canonical: "/sv/wiki/a", languages: both });
  });
});
