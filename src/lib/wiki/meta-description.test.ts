import { describe, expect, it } from "vitest";
import { wikiBookDescription, wikiPageDescription } from "./meta-description";

const book = { title: "Beasts", titleSv: "Bestar", description: "All beasts.", descriptionSv: "Alla bestar.", translations: { es: { title: "Bestias", description: "Todas las bestias." } }, gmOnly: false };
const page = { title: "Wolf", titleSv: "Varg", summary: "A wolf.", summarySv: "En varg.", translations: { es: { title: "Lobo", summary: "Un lobo." } } };

describe("the wiki's descriptions", () => {
  it("are the summary in the language the page is shown in", () => {
    expect(wikiPageDescription(page, book, "en")).toEqual({ description: "A wolf." });
    expect(wikiPageDescription(page, book, "sv")).toEqual({ description: "En varg." });
    expect(wikiPageDescription(page, book, "es")).toEqual({ description: "Un lobo." });
    expect(wikiPageDescription({ ...page, titleSv: null, summarySv: null }, book, "sv")).toEqual({ description: "A wolf." });
  });

  it("fall back to the book's, and to nothing", () => {
    expect(wikiPageDescription({ ...page, summary: " " }, book, "en")).toEqual({ description: "All beasts." });
    expect(wikiBookDescription({ ...book, description: null }, "en")).toEqual({});
  });

  it("never give away a page written for the game master", () => {
    expect(wikiPageDescription(page, { ...book, gmOnly: true }, "sv")).toEqual({ description: "Alla bestar." });
    expect(wikiPageDescription(page, { ...book, gmOnly: true }, "es")).toEqual({ description: "Todas las bestias." });
  });
});
