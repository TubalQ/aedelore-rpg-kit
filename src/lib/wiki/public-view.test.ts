import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/api-auth", () => ({ sessionAuth: async () => null }));

const { toPublicWiki } = await import("./public-view");

// The public view of a wiki entry: spoilers stripped and the author note
// hidden unless the caller is an admin, and no *Sv key for anyone. The
// stripped text is kept per page, language and version.

const updatedAt = new Date("2026-12-01T10:00:00Z");
const spoiler = (text: string) => `<p>${text}</p><div class="spoiler"><p>Secret.</p></div>`;

describe("toPublicWiki", () => {
  it("keeps the English and the Swedish text of the same page and version apart", () => {
    const en = toPublicWiki({ id: 41, updatedAt, lang: "en", content: spoiler("English") }, false);
    const sv = toPublicWiki({ id: 41, updatedAt, lang: "sv", content: spoiler("Svenska") }, false);
    expect(en.content).toContain("English");
    expect(sv.content).toContain("Svenska");
    expect(sv.content).not.toContain("English");
    expect(sv.content).not.toContain("Secret");
    // Asked again, each comes from its own entry.
    expect(toPublicWiki({ id: 41, updatedAt, lang: "en", content: spoiler("English") }, false).content).toBe(en.content);
  });

  it("deletes every *Sv key, the translations and the author note for a reader", () => {
    const out = toPublicWiki({ id: 1, title: "Wolf", titleSv: "Varg", summarySv: null, contentSv: "x", descriptionSv: "y", translations: { es: { title: "Lobo", content: "Secret." } }, authorNote: "Private." }, false);
    expect(out).toEqual({ id: 1, title: "Wolf" });
  });

  it("deletes the *Sv keys for an admin too, and keeps the author note and spoilers", () => {
    const out = toPublicWiki({ id: 1, title: "Wolf", titleSv: "Varg", authorNote: "Private.", content: spoiler("Text") }, true);
    expect(out).toEqual({ id: 1, title: "Wolf", authorNote: "Private.", content: spoiler("Text") });
  });
});
