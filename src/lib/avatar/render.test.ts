import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { renderAvatar } from "./render";
import { AVATAR_RENDER_VERSION, AVATAR_STYLES, type AvatarStyle } from "./styles";

// The <dc:title> DiceBear writes into each style's SVG. It shows that a name
// draws its own definition (pixelArt pointing at adventurer.json would still
// give a valid SVG). The Record makes the compiler ask for every style.
const TITLES: Record<AvatarStyle, string> = {
  adventurer: "Adventurer",
  avataaars: "Avataaars",
  bottts: "Bottts",
  lorelei: "Lorelei",
  micah: "Avatar Illustration System",
  notionists: "Notionists",
  pixelArt: "Pixel Art",
  thumbs: "Thumbs",
};

// The installed DiceBear major. The package exports only its entry point,
// so its package.json is read from next to that.
function installedMajor(pkg: string): string {
  const entry = createRequire(import.meta.url).resolve(pkg);
  let dir = dirname(entry);
  while (!dir.endsWith(join("node_modules", pkg))) {
    if (dir === dirname(dir)) throw new Error(`no package folder for ${pkg} above ${entry}`);
    dir = dirname(dir);
  }
  const { version } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { version: string };
  return version.split(".")[0];
}

describe("renderAvatar", () => {
  it.each(AVATAR_STYLES)("draws %s as an SVG", (style) => {
    const svg = renderAvatar(style, "Arannis");
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg.endsWith("</svg>")).toBe(true);
    // The definitions are checked by DiceBear; nothing in them may run code
    // or load anything from outside.
    expect(svg).not.toMatch(/<script|\son\w+=|href="(?:https?:|javascript:)/i);
  });

  it.each(AVATAR_STYLES)("draws %s from its own definition", (style) => {
    const titles = [...renderAvatar(style, "Arannis").matchAll(/<dc:title>([^<]*)<\/dc:title>/g)].map((m) => m[1]);
    expect(titles).toEqual([TITLES[style]]);
  });

  it("gives the same figure for the same seed and style every time", () => {
    for (const style of AVATAR_STYLES) {
      expect(renderAvatar(style, "Arannis")).toBe(renderAvatar(style, "Arannis"));
    }
  });

  it.each(AVATAR_STYLES)("gives different figures for different seeds in %s", (style) => {
    expect(renderAvatar(style, "Arannis")).not.toBe(renderAvatar(style, "Brenna"));
  });

  it("draws with the DiceBear major that the URL names", () => {
    // A new major can change every figure. AVATAR_RENDER_VERSION is in each
    // avatar URL, so it has to follow, or browsers keep old figures next to
    // new ones under the same URL.
    expect(AVATAR_RENDER_VERSION.split(".")[0]).toBe(installedMajor("@dicebear/core"));
  });
});
