import { describe, expect, it } from "vitest";
import { bookDate, bookNumber, bookPagesText, bookStartWays, downloadLabel, otherEditionLabel } from "./book";

const edition = { file: "b.pdf", cover: "/c.webp", pages: 1488, sizeMb: 53.5, version: "2026-12-19", samples: [] };

describe("the book's words in the reader's language", () => {
  it("writes numbers and the version day the reader's way", () => {
    expect([bookNumber(1488, "en"), bookNumber(53.5, "en"), bookNumber(53.5, "sv")]).toEqual(["1,488", "53.5", "53,5"]);
    expect(bookDate("2026-12-19", "en")).toBe("19 December 2026");
    expect(bookDate("2026-12-19", "sv")).toBe("19 december 2026");
  });

  it("names the language on the button only when the file is in another than the reader's", () => {
    expect(downloadLabel("sv", edition, "sv")).toBe("Ladda ner gratis (PDF, 53,5 MB)");
    expect(downloadLabel("en", edition, "sv")).toBe("Ladda ner gratis (PDF, 53,5 MB, på engelska)");
    expect(downloadLabel("en", edition, "en")).toBe("Download free (PDF, 53.5 MB)");
  });

  it("names another edition's language in itself", () => {
    // In parts, so the name can carry its own lang for screen readers.
    expect(otherEditionLabel("es", edition, "en")).toBe("In Spanish: 1,488 pages, 53.5 MB");
    expect(otherEditionLabel("en", edition, "sv")).toBe("På engelska: 1\u00a0488 sidor, 53,5 MB");
  });

  it("says the shown edition's page count under the landing's heading", () => {
    expect(bookPagesText(edition, "en")).toBe("1,488 pages with rules, places, gods and creatures.");
    expect(bookPagesText({ ...edition, pages: 494 }, "sv")).toBe("494 sidor med regler, platser, gudar och varelser.");
  });

  it("leads to the adventures and the wiki in the reader's language, and to the sheet only when there is one", () => {
    const ways = bookStartWays("ready-to-play-adventures", "en", { ...edition, sheet: { file: "s.pdf", sizeMb: 1 } }, "sv");
    expect(ways.map((w) => [w.href, w.file ?? false])).toEqual([
      ["/sv/wiki/ready-to-play-adventures", false],
      ["/api/book?lang=en&sheet=1", true],
      ["/sv/wiki", false],
    ]);
    expect(ways[1].text).toBe("Att fylla i för hand vid bordet. PDF, 1 MB.");
    expect(bookStartWays(null, "en", edition, "en").map((w) => w.href)).toEqual(["/wiki"]);
  });
});
