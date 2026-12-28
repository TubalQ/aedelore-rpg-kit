import { describe, expect, it } from "vitest";
import { bookReadingOrder, byShownOrder, localizeBook, localizePage, writtenLocales } from "./localize";

// A wiki row is shown whole in one language: the Swedish version when the
// reader reads Swedish and the row has one, the English one otherwise, never a
// mix; no *Sv key and no `translations` is left, and `lang` says which language came.

const page = {
  id: 1,
  slug: "wolf",
  title: "Wolf",
  summary: "A wolf.",
  content: "<p>Wolves.</p>",
  titleSv: "Varg",
  summarySv: null,
  contentSv: "<p>Vargar.</p>",
  translations: {},
  sortOrder: 0,
};

describe("localizePage", () => {
  it("shows the Swedish version whole to a reader in Swedish, its missing summary included", () => {
    expect(localizePage(page, "sv")).toEqual({ id: 1, slug: "wolf", title: "Varg", summary: null, content: "<p>Vargar.</p>", sortOrder: 0, lang: "sv" });
  });

  it("shows English to a reader in English, and to a reader in Swedish of a page without a Swedish version", () => {
    const en = { id: 1, slug: "wolf", title: "Wolf", summary: "A wolf.", content: "<p>Wolves.</p>", sortOrder: 0, lang: "en" };
    expect(localizePage(page, "en")).toEqual(en);
    expect(localizePage({ ...page, titleSv: null, contentSv: null }, "sv")).toEqual(en);
  });

  it("touches only the fields the row has (a list row without content)", () => {
    const row = { id: 2, title: "Bear", summary: null, titleSv: "Björn", summarySv: "En björn.", translations: {} };
    expect(localizePage(row, "sv")).toEqual({ id: 2, title: "Björn", summary: "En björn.", lang: "sv" });
    expect(Object.keys(localizePage(row, "en"))).not.toContain("content");
  });
});

describe("localizeBook", () => {
  it("swaps the title and description", () => {
    const book = { id: 1, title: "Bestiary", description: "Beasts.", titleSv: "Bestiarium", descriptionSv: null, translations: {} };
    expect(localizeBook(book, "sv")).toEqual({ id: 1, title: "Bestiarium", description: null, lang: "sv" });
    expect(localizeBook(book, "en")).toEqual({ id: 1, title: "Bestiary", description: "Beasts.", lang: "en" });
  });
});

describe("a further language (wiki_translations)", () => {
  const es = { title: "Lobo", summary: "Un lobo.", content: "<p>Los lobos.</p>" };
  const inThree = { ...page, translations: { es } };

  it("shows its version whole to its reader, and to no one else", () => {
    expect(localizePage(inThree, "es")).toEqual({ id: 1, slug: "wolf", ...es, sortOrder: 0, lang: "es" });
    expect(localizePage(inThree, "en")).toMatchObject({ title: "Wolf", lang: "en" });
    expect(localizePage(inThree, "sv")).toMatchObject({ title: "Varg", lang: "sv" });
  });

  it("shows English, never Swedish, where it has no version", () => {
    expect(localizePage(page, "es")).toMatchObject({ title: "Wolf", summary: "A wolf.", content: "<p>Wolves.</p>", lang: "en" });
  });

  it("leaves a field its version does not have empty, never in English", () => {
    expect(localizePage({ ...page, translations: { es: { title: "Lobo" } } }, "es")).toMatchObject({ title: "Lobo", summary: null, content: null, lang: "es" });
  });

  it("gives the later of the two times, so a text kept by its time is never an old one", () => {
    const updatedAt = new Date(1000);
    const row = (at: number) => ({ ...page, updatedAt, translations: { es: { ...es, updatedAt: at } } });
    expect(localizePage(row(2000), "es").updatedAt).toEqual(new Date(2000));
    expect(localizePage(row(500), "es").updatedAt).toEqual(updatedAt);
    expect(localizePage(row(2000), "en").updatedAt).toEqual(updatedAt);
  });

  it("is an address of the page only where it has a version", () => {
    expect(writtenLocales(inThree)).toEqual(["sv", "en", "es"]);
    expect(writtenLocales(page)).toEqual(["sv", "en"]);
    expect(writtenLocales({ titleSv: null, translations: { es: { title: "Lobo" } } })).toEqual(["en", "es"]);
  });
});

describe("byShownOrder", () => {
  it("orders by sortOrder, then by the title as shown, in the reader's alphabet", () => {
    const rows = [
      { sortOrder: 0, title: "Örn" },
      { sortOrder: 0, title: "Älg" },
      { sortOrder: 0, title: "Varg" },
      { sortOrder: -1, title: "Zebra" },
    ];
    expect([...rows].sort(byShownOrder("sv")).map((r) => r.title)).toEqual(["Zebra", "Varg", "Älg", "Örn"]);
  });
});

describe("bookReadingOrder", () => {
  // The queries give the chapters and pages by their English titles; the
  // Swedish titles sort the other way round, chapters included.
  const chapterRows = [
    { id: 1, sortOrder: 0, title: "Animals", titleSv: "Varelser", description: null, descriptionSv: null, translations: {} },
    { id: 2, sortOrder: 0, title: "Places", titleSv: "Platser", description: null, descriptionSv: null, translations: {} },
  ];
  const row = (slug: string, chapterId: number | null, title: string, titleSv: string | null) => ({
    slug,
    chapterId,
    sortOrder: 0,
    title,
    titleSv,
    summary: null,
    summarySv: null,
    translations: {},
  });
  const pageRows = [
    row("eagle", 1, "Eagle", "Örn"),
    row("lynx", 1, "Lynx", null),
    row("wolf", 1, "Wolf", "Varg"),
    row("cave", 2, "Cave", "Grotta"),
    row("index", null, "Index", null),
  ];

  it("walks the chapters and their pages by the titles a reader in Swedish sees, pages outside a chapter last", () => {
    const { chapters, pages } = bookReadingOrder(chapterRows, pageRows, "sv");
    expect(chapters.map((c) => c.title)).toEqual(["Platser", "Varelser"]);
    expect(pages.map((p) => p.title)).toEqual(["Grotta", "Lynx", "Varg", "Örn", "Index"]);
    expect(pages.map((p) => p.lang)).toEqual(["sv", "en", "sv", "sv", "en"]);
  });

  it("walks them by the English titles for a reader in English", () => {
    const { chapters, pages } = bookReadingOrder(chapterRows, pageRows, "en");
    expect(chapters.map((c) => c.title)).toEqual(["Animals", "Places"]);
    expect(pages.map((p) => p.slug)).toEqual(["eagle", "lynx", "wolf", "cave", "index"]);
  });

  it("puts a chapter's sortOrder before its title", () => {
    const { pages } = bookReadingOrder([{ ...chapterRows[0], sortOrder: -1 }, chapterRows[1]], pageRows, "sv");
    expect(pages.map((p) => p.slug)).toEqual(["lynx", "wolf", "eagle", "cave", "index"]);
  });
});
