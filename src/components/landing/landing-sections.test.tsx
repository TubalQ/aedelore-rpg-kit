// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { localizeLanding } from "@/lib/landing/localize";
import type { Locale } from "@/lib/schemas/preferences";
import { activeSystem } from "@/systems";
import type { LandingConfig } from "@/systems/types";
import { LandingBook } from "./landing-sections";

const oldBook = { heading: "Book", text: "", label: "Download (in English)", labelSv: "Ladda ner (på svenska)", other: "Also in Swedish", otherSv: "Också på engelska", cover: "", file: "en.pdf", fileSv: "sv.pdf" };
const edition = (file: string, pages: number) => ({ file, cover: `/${file}.webp`, pages, sizeMb: 53, version: "2026-12-20", samples: [] });

/** The book section as a reader in `locale` gets it. */
function section(locale: Locale, book: NonNullable<LandingConfig["book"]> = oldBook): HTMLElement {
  const shown = localizeLanding({ ...activeSystem.landing, book }, locale, undefined).book;
  const host = document.createElement("div");
  if (shown) host.innerHTML = renderToStaticMarkup(<LandingBook book={shown} locale={locale} />);
  return host;
}

/** The book section's links as a reader in `locale` gets them. */
function links(locale: Locale, book?: NonNullable<LandingConfig["book"]>): [string | null, string][] {
  return [...section(locale, book).querySelectorAll("a")].map((a) => [a.getAttribute("href"), a.textContent ?? ""]);
}

describe("the book on the landing page", () => {
  it("is the Swedish one in Swedish, and the English one, which says so, in any other language", () => {
    expect(links("sv")).toEqual([["/api/book?lang=sv", "Ladda ner (på svenska)"], ["/api/book?lang=en", "Också på engelska"]]);
    const english = [["/api/book?lang=en", "Download (in English)"], ["/api/book?lang=sv", "Also in Swedish"]];
    expect(links("en")).toEqual(english);
    expect(links("es")).toEqual(english);
  });

  it("takes the cover, the button and a line per other language from the editions, with the way to the book page", () => {
    const book = { ...oldBook, editions: { en: edition("en.pdf", 488), sv: edition("sv.pdf", 494), es: edition("es.pdf", 500) } };
    expect(links("sv", book)).toEqual([
      ["/api/book?lang=sv", "Ladda ner gratis (PDF, 53 MB)"],
      ["/api/book?lang=en", "På engelska: 488 sidor, 53 MB"],
      ["/api/book?lang=es", "På spanska: 500 sidor, 53 MB"],
      ["/sv/book", "Mer om boken"],
    ]);
    expect(section("es", book).querySelector("img")?.getAttribute("src")).toBe("/es.pdf.webp");
    expect(links("en", book).map(([href]) => href)).toEqual(["/api/book?lang=en", "/api/book?lang=sv", "/api/book?lang=es", "/book"]);
  });

  it("gives a reader without an edition in the language the English one, and says so", () => {
    const { fileSv: _old, ...withoutSv } = oldBook;
    const book = { ...withoutSv, editions: { en: edition("en.pdf", 488) } };
    expect(links("sv", book)).toEqual([["/api/book?lang=en", "Ladda ner gratis (PDF, 53 MB, på engelska)"], ["/sv/book", "Mer om boken"]]);
  });

  it("keeps the old Swedish file for a Swedish reader when there is no Swedish edition", () => {
    // Migration 0117 adds no Swedish edition when /system-admin had changed that file.
    const book = { ...oldBook, editions: { en: edition("en.pdf", 488) } };
    expect(links("sv", book)).toEqual([["/api/book?lang=sv", "Ladda ner (på svenska)"], ["/api/book?lang=en", "Också på engelska"]]);
  });

  it("renders without editions exactly as before them", () => {
    expect(section("sv").innerHTML).toMatchInlineSnapshot(`"<section class="mx-auto grid max-w-5xl items-center gap-8 px-6 pb-16 md:grid-cols-[300px_1fr] md:gap-16 md:pb-24"><img alt="Bokens omslag" loading="lazy" class="mx-auto w-56 rounded-r shadow-[0_22px_50px_rgba(0,0,0,.55)] md:w-full"><div><h2 class="text-balance font-(family-name:--font-cinzel) text-[clamp(28px,3.2vw,42px)] leading-tight text-accent-gold">Book</h2><p class="mb-7 mt-4 font-display text-xl text-text-base"></p><a href="/api/book?lang=sv" download="" rel="nofollow" class="block rounded border border-accent-gold bg-accent-gold px-8 py-3.5 text-center font-semibold text-[#17130a] transition hover:brightness-110 sm:inline-block">Ladda ner (på svenska)</a><p class="mt-4 text-center sm:text-left"><a href="/api/book?lang=en" download="" rel="nofollow" class="inline-block py-2 text-sm text-text-muted underline underline-offset-4 transition hover:text-accent-gold">Också på engelska</a></p></div></section>"`);
  });
});
