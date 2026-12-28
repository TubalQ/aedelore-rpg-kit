import { describe, expect, it } from "vitest";
import { CreateBookSchema, CreateChapterSchema, CreatePageSchema, UpdateBookSchema, UpdateChapterSchema, UpdatePageSchema } from "./wiki";

// A Swedish version is whole: a page's title and text come together, a
// description needs a title, and removing the title removes it too in the
// same body, so nothing reaches the database's checks as a 500. A page's
// summaries are derived on the server, so a body's are dropped.
// An update without the Swedish keys leaves them as they are (no defaults).

const page = { bookId: 1, title: "Wolf", slug: "wolf" };

describe("the Swedish version in the page schemas", () => {
  it("takes the title and text together, trimmed", () => {
    expect(CreatePageSchema.parse({ ...page, titleSv: " Varg ", contentSv: "<p>Vargar.</p>" })).toMatchObject({ titleSv: "Varg" });
    expect(UpdatePageSchema.safeParse({ titleSv: "Varg", contentSv: "" }).success).toBe(true);
  });

  it("refuses a title without a text, a text without a title, and a blank title", () => {
    expect(UpdatePageSchema.safeParse({ titleSv: "Varg" }).success).toBe(false);
    expect(UpdatePageSchema.safeParse({ contentSv: "<p>Vargar.</p>" }).success).toBe(false);
    expect(UpdatePageSchema.safeParse({ titleSv: null, contentSv: "<p>x</p>" }).success).toBe(false);
    expect(UpdatePageSchema.safeParse({ titleSv: " ", contentSv: "<p>x</p>" }).success).toBe(false);
  });

  it("drops the summaries a body still sends, and removes the version with its title and text alone", () => {
    expect(UpdatePageSchema.parse({ summarySv: "Kort.", summary: "Short." })).toEqual({});
    expect(CreatePageSchema.parse({ ...page, summary: "Short.", content: "<p>Wolves.</p>" })).not.toHaveProperty("summary");
    expect(UpdatePageSchema.parse({ titleSv: null, contentSv: null, summarySv: "Kort." })).toEqual({ titleSv: null, contentSv: null });
  });

  it("leaves the Swedish keys out of an update that does not name them", () => {
    const parsed = UpdatePageSchema.parse({ title: "Wolf" });
    expect(Object.keys(parsed)).toEqual(["title"]);
    expect(Object.keys(UpdateBookSchema.parse({ title: "B" }))).toEqual(["title"]);
    expect(Object.keys(UpdateChapterSchema.parse({ title: "C" }))).toEqual(["title"]);
  });
});

describe("the Swedish version in the book and chapter schemas", () => {
  it("takes a title alone or with a description", () => {
    expect(UpdateBookSchema.safeParse({ titleSv: "Bok" }).success).toBe(true);
    expect(UpdateChapterSchema.safeParse({ titleSv: "Kapitel", descriptionSv: "Om." }).success).toBe(true);
    expect(CreateChapterSchema.safeParse({ bookId: 1, title: "C", slug: "c", titleSv: "K" }).success).toBe(true);
  });

  it("refuses a description without a title, and removing the title without the description", () => {
    expect(UpdateBookSchema.safeParse({ descriptionSv: "Om." }).success).toBe(false);
    expect(CreateBookSchema.safeParse({ title: "B", slug: "b", descriptionSv: "Om." }).success).toBe(false);
    expect(UpdateChapterSchema.safeParse({ titleSv: null }).success).toBe(false);
    expect(UpdateChapterSchema.safeParse({ titleSv: null, descriptionSv: null }).success).toBe(true);
  });
});
