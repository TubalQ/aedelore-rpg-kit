import { describe, expect, it } from "vitest";
import { createCharacterFromJoin, inviteText, joinPath } from "./invite";

describe("inviteText", () => {
  it("builds the join link with the code", () => {
    expect(inviteText("link", "https://example.org", "ABC123")).toBe("https://example.org/campaigns/join?code=ABC123");
  });

  it("gives the bare code for reading out", () => {
    expect(inviteText("code", "https://example.org", "ABC123")).toBe("ABC123");
  });
});

describe("joinPath", () => {
  it("is the bare join page without a code", () => {
    expect(joinPath()).toBe("/campaigns/join");
    expect(joinPath("")).toBe("/campaigns/join");
  });

  it("fills in the code and the character to bring", () => {
    expect(joinPath("ABCD1234")).toBe("/campaigns/join?code=ABCD1234");
    expect(joinPath("ABCD1234", 7)).toBe("/campaigns/join?code=ABCD1234&character=7");
    expect(joinPath(undefined, 7)).toBe("/campaigns/join?character=7");
  });
});

describe("createCharacterFromJoin", () => {
  it("sends the wizard back to the join page with the code kept", () => {
    const url = new URL(createCharacterFromJoin(" ABCD1234 "), "http://app.invalid");
    expect(url.pathname).toBe("/characters/new");
    expect(url.searchParams.get("returnTo")).toBe("/campaigns/join?code=ABCD1234");
  });

  it("keeps a typed code whole, also characters that mean something in an address", () => {
    const url = new URL(createCharacterFromJoin("AB&C=D#"), "http://app.invalid");
    expect(url.searchParams.get("returnTo")).toBe("/campaigns/join?code=AB%26C%3DD%23");
  });

  it("goes back to the bare join page before a code is typed", () => {
    expect(createCharacterFromJoin("")).toBe("/characters/new?returnTo=%2Fcampaigns%2Fjoin");
  });
});
