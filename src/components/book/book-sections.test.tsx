// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import { bookFor } from "@/lib/landing/landing";
import type { Locale } from "@/lib/schemas/preferences";
import type { BookEdition } from "@/lib/schemas/system-data";
import { BookFacts, BookHero, BookInside } from "./book-sections";

const edition = (file: string, samples: string[] = []): BookEdition => ({ file, cover: `/${file}.webp`, pages: 488, sizeMb: 53, version: "2026-12-19", samples });
const book = { heading: "", text: "", label: "", cover: "", file: "en.pdf", author: "The Author", editions: { en: edition("en.pdf", ["/p1.webp"]), sv: edition("sv.pdf") } };

function render(element: ReactElement): HTMLElement {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(element);
  return host;
}
function shownFor(locale: Locale) {
  const shown = bookFor(book, locale);
  if (!shown.edition) throw new Error("no edition");
  return { ...shown, edition: shown.edition };
}

describe("the book page", () => {
  it("offers the reader's edition with its cover, and the others by name", () => {
    const hero = render(<BookHero book={book} shown={shownFor("sv")} locale="sv" />);
    expect(hero.querySelector("img")?.getAttribute("src")).toBe("/sv.pdf.webp");
    expect([...hero.querySelectorAll("a")].map((a) => [a.getAttribute("href"), a.textContent])).toEqual([
      ["/api/book?lang=sv", "Ladda ner gratis (PDF, 53 MB)"],
      ["/api/book?lang=en", "På engelska: 488 sidor, 53 MB"],
    ]);
  });

  it("gives a reader in a language without an edition the English one, and the button says so", () => {
    const hero = render(<BookHero book={book} shown={shownFor("es")} locale="es" />);
    const button = hero.querySelector("a");
    expect(button?.getAttribute("href")).toBe("/api/book?lang=en");
    expect(button?.getAttribute("hreflang")).toBe("en");
    expect(button?.textContent).toMatch(/\(PDF, 53 MB, .+\)/);
  });

  it("lists the facts in the reader's language", () => {
    const facts = render(<BookFacts author={book.author} shown={shownFor("sv")} locale="sv" />);
    expect([...facts.querySelectorAll("dd")].map((d) => d.textContent)).toEqual(["Svenska", "488", "PDF, 53 MB", "19 december 2026", "The Author", "Gratis"]);
    const noAuthor = render(<BookFacts author={undefined} shown={shownFor("en")} locale="en" />);
    expect([...noAuthor.querySelectorAll("dt")].map((d) => d.textContent)).not.toContain("Author");
  });

  it("shows the sample pages lazily with their size, and nothing without any", () => {
    const img = render(<BookInside samples={["/p1.webp"]} locale="en" />).querySelector("img");
    expect([img?.getAttribute("loading"), img?.getAttribute("width"), img?.getAttribute("height"), img?.getAttribute("alt")]).toEqual(["lazy", "1400", "990", "Two pages from the book"]);
    expect(render(<BookInside samples={[]} locale="en" />).innerHTML).toBe("");
  });
});
