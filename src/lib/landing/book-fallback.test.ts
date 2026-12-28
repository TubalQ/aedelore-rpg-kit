import { describe, expect, it, vi } from "vitest";
import { bookPagesText, downloadLabel, editionLanguageFact, otherEditionLabel } from "./book";

// A language whose dictionary lacks the book's texts (Spanish here, until they are
// translated; German or French when they come): the text falls back to English, and the
// language's name and the numbers put into it must be English too, never "in inglés".
vi.mock("@/lib/i18n/es", () => ({ es: { "bookPage.factLanguage": "Idioma" } }));

const edition = { file: "b.pdf", cover: "/c.webp", pages: 1488, sizeMb: 53.5, version: "2026-12-19", samples: [] };

describe("the book's words where the reader's language lacks the text", () => {
  it("names the language and writes the numbers in the language the text falls back to", () => {
    expect(downloadLabel("en", edition, "es")).toBe("Download free (PDF, 53.5 MB, in English)");
    expect(downloadLabel("es", edition, "es")).toBe("Download free (PDF, 53.5 MB)");
    expect(otherEditionLabel("sv", edition, "es")).toBe("In Swedish: 1,488 pages, 53.5 MB");
    expect(bookPagesText(edition, "es")).toBe("1,488 pages with rules, places, gods and creatures.");
  });

  it("names the language in the reader's language where the label is theirs", () => {
    expect(editionLanguageFact("en", "es")).toBe("Inglés");
    expect(editionLanguageFact("en", "sv")).toBe("Engelska");
  });
});
