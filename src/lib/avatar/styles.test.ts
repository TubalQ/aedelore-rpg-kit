import { describe, expect, it } from "vitest";
import { AVATAR_RENDER_VERSION, DEFAULT_AVATAR_STYLE, avatarUrl, isAvatarStyle } from "./styles";

function query(url: string): URLSearchParams {
  const [path, search] = url.split("?");
  expect(path).toBe("/api/avatar");
  return new URLSearchParams(search);
}

describe("avatarUrl", () => {
  it("names seed, style and render version", () => {
    const q = query(avatarUrl("Arannis", "bottts"));
    expect(q.get("seed")).toBe("Arannis");
    expect(q.get("style")).toBe("bottts");
    expect(q.get("v")).toBe(AVATAR_RENDER_VERSION);
  });

  it("encodes seeds with spaces and symbols", () => {
    const q = query(avatarUrl("Ann & Mira?#1", "micah"));
    expect(q.get("seed")).toBe("Ann & Mira?#1");
  });

  it("falls back to the default seed and style", () => {
    const q = query(avatarUrl("", "no-such-style"));
    expect(q.get("seed")).toBe("default");
    expect(q.get("style")).toBe(DEFAULT_AVATAR_STYLE);
  });
});

describe("isAvatarStyle", () => {
  it("knows the stored names and nothing else", () => {
    expect(isAvatarStyle("pixelArt")).toBe(true);
    expect(isAvatarStyle("pixel-art")).toBe(false);
    expect(isAvatarStyle("constructor")).toBe(false);
    expect(isAvatarStyle(undefined)).toBe(false);
  });
});
