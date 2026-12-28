import { describe, expect, it } from "vitest";
import { landing as landingSchema } from "@/lib/schemas/system-data";
import { activeSystem } from "@/systems";
import type { LandingConfig } from "@/systems/types";
import { localizeLanding } from "./localize";

const landing: LandingConfig = {
  ...activeSystem.landing,
  footer: "The end",
  footerSv: "Slut",
  ways: [{ title: "Read", titleSv: "Läs", text: "All of it.", textSv: " ", href: "/wiki" }],
  races: { chapter: "", heading: "Races", wikiBook: "b", items: [{ name: "Elves", nameSv: "Alver", desc: "Wise." }] },
};

describe("localizeLanding", () => {
  it("leaves the texts alone in English", () => {
    const shown = localizeLanding(landing, "en", undefined);
    expect(shown.footer).toBe("The end");
    expect(shown.ways?.[0].title).toBe("Read");
  });

  it("takes the Swedish twin at any depth, and the base text where the twin is missing or blank", () => {
    const shown = localizeLanding(landing, "sv", undefined);
    expect(shown.footer).toBe("Slut");
    expect(shown.ways?.[0]).toMatchObject({ title: "Läs", text: "All of it.", href: "/sv/wiki" });
    expect(shown.races.heading).toBe("Races");
  });

  it("keeps the English texts in a language without its own, with the links in that language", () => {
    const shown = localizeLanding(landing, "es", undefined);
    expect(shown.footer).toBe("The end");
    expect(shown.ways?.[0]).toMatchObject({ title: "Read", href: "/es/wiki" });
  });

  it("links a race to its page by the English name in both languages", () => {
    for (const locale of ["en", "sv"] as const) expect(localizeLanding(landing, locale, undefined).races.items[0].slug).toBe("elves");
    expect(localizeLanding(landing, "sv", undefined).races.items[0].name).toBe("Alver");
  });
});

describe("the landing schema", () => {
  const book = { heading: "h", text: "t", label: "l", cover: "/c.webp" };
  it.each(["../x.pdf", "a/b.pdf", ".hidden.pdf", "book.exe", ""])("refuses %j as the book's file", (file) => {
    expect(landingSchema.safeParse({ ...landing, book: { ...book, file } }).success).toBe(false);
  });
  it("keeps every field of the bundled landing", () => {
    expect(landingSchema.parse(activeSystem.landing)).toEqual(activeSystem.landing);
  });
});
