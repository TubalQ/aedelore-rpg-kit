import { describe, expect, it } from "vitest";
import { newShareCode } from "./share-code";

// Invite codes went from 8 hex characters (32 bits) to 8 base32
// characters (40 bits), same length, so the field and the column still fit.

describe("newShareCode", () => {
  it("gives 8 characters of base32", () => {
    for (let i = 0; i < 200; i++) expect(newShareCode()).toMatch(/^[A-Z2-7]{8}$/);
  });

  it("uses the whole alphabet, so all 40 bits are random", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i++) for (const c of newShareCode()) seen.add(c);
    expect(seen.size).toBe(32);
  });
});
