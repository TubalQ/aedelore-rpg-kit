import { describe, expect, it } from "vitest";
import { PRIVACY_SECTIONS, privacySections } from "./sections";

describe("privacySections", () => {
  it("shows the forum's section only on an installation with a forum", () => {
    expect(privacySections("https://example.org/forum").map((s) => s.id)).toEqual(PRIVACY_SECTIONS.map((s) => s.id));
    expect(privacySections(null).map((s) => s.id)).toEqual(PRIVACY_SECTIONS.filter((s) => s.id !== "forum").map((s) => s.id));
  });
});
