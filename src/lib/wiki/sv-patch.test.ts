import { describe, expect, it } from "vitest";
import { WIKI_LOCALIZED } from "@/lib/schemas/wiki";
import { svIncomplete, svPatch, svRemoves } from "./sv-patch";

// What the wiki editors send for a Swedish version: nothing when it is as
// loaded, all nulls when it is cleared, otherwise the whole version.

const PAGE = WIKI_LOCALIZED.page;
const BOOK = WIKI_LOCALIZED.book;
const loaded = { titleSv: "Varg", summarySv: null, contentSv: "<p>Vargar.</p>" };

describe("svPatch", () => {
  it("sends nothing when the form holds what was loaded (null as blank)", () => {
    expect(svPatch(PAGE, { titleSv: "Varg", summarySv: "", contentSv: "<p>Vargar.</p>" }, loaded)).toEqual({});
    expect(svPatch(PAGE, { titleSv: "", summarySv: "", contentSv: "" }, { titleSv: null, summarySv: null, contentSv: null })).toEqual({});
  });

  it("sends every key as null when every Swedish field is blank", () => {
    expect(svPatch(PAGE, { titleSv: " ", summarySv: "", contentSv: "" }, loaded)).toEqual({ titleSv: null, summarySv: null, contentSv: null });
    expect(svPatch(BOOK, { titleSv: "", descriptionSv: "" }, { titleSv: "Bok", descriptionSv: "Om." })).toEqual({ titleSv: null, descriptionSv: null });
  });

  it("sends the whole version on a change: the title trimmed, a blank summary as null, the text as it is", () => {
    expect(svPatch(PAGE, { titleSv: " Varg ", summarySv: "", contentSv: "<p>Nytt.</p>" }, loaded, "content")).toEqual({
      titleSv: "Varg",
      summarySv: null,
      contentSv: "<p>Nytt.</p>",
    });
    expect(svPatch(PAGE, { titleSv: "Varg", summarySv: "", contentSv: "" }, { titleSv: null, summarySv: null, contentSv: null }, "content")).toEqual({
      titleSv: "Varg",
      summarySv: null,
      contentSv: "",
    });
    // Without a text field every blank optional field is null, content too.
    expect(svPatch(PAGE, { titleSv: "Varg", summarySv: "", contentSv: "" }, { titleSv: null, summarySv: null, contentSv: null })).toEqual({
      titleSv: "Varg",
      summarySv: null,
      contentSv: null,
    });
  });
});

describe("svIncomplete", () => {
  it("is true for Swedish text without a Swedish title", () => {
    expect(svIncomplete(PAGE, { titleSv: "", summarySv: "", contentSv: "<p>Text.</p>" })).toBe(true);
    expect(svIncomplete(BOOK, { titleSv: " ", descriptionSv: "Om." })).toBe(true);
    expect(svIncomplete(PAGE, { titleSv: "Varg", summarySv: "", contentSv: "" })).toBe(false);
    expect(svIncomplete(PAGE, { titleSv: "", summarySv: "", contentSv: "" })).toBe(false);
  });
});

describe("svRemoves", () => {
  it("is true when a saved version would be cleared", () => {
    expect(svRemoves(PAGE, { titleSv: "", summarySv: "", contentSv: "" }, loaded)).toBe(true);
    expect(svRemoves(PAGE, { titleSv: "", summarySv: "", contentSv: "" }, { titleSv: null })).toBe(false);
    expect(svRemoves(PAGE, { titleSv: "Varg", summarySv: "", contentSv: "" }, loaded)).toBe(false);
  });
});
