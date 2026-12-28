// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { dropForeignImages, ownImageSrc } from "@/lib/wiki/image-src";

const ORIGIN = "https://app.example.com";

describe("ownImageSrc", () => {
  it("keeps an uploaded image as a path", () => {
    expect(ownImageSrc("/api/media/wiki/wiki-1-ab.webp", ORIGIN)).toBe("/api/media/wiki/wiki-1-ab.webp");
    expect(ownImageSrc("  /uploads/wiki/old.webp  ", ORIGIN)).toBe("/uploads/wiki/old.webp");
    expect(ownImageSrc("https://app.example.com/api/media/wiki/a.webp", ORIGIN)).toBe("/api/media/wiki/a.webp");
  });

  it("refuses an image from another origin", () => {
    expect(ownImageSrc("https://example.com/a.png", ORIGIN)).toBeNull();
    expect(ownImageSrc("//example.com/a.png", ORIGIN)).toBeNull();
    expect(ownImageSrc("http://app.example.com/uploads/a.webp", ORIGIN)).toBeNull();
    expect(ownImageSrc("https://aedelore.nu/uploads/wiki/a.webp", ORIGIN)).toBeNull();
  });

  it("refuses data:, javascript: and empty input", () => {
    expect(ownImageSrc("data:image/png;base64,AAAA", ORIGIN)).toBeNull();
    expect(ownImageSrc("javascript:alert(1)", ORIGIN)).toBeNull();
    expect(ownImageSrc("   ", ORIGIN)).toBeNull();
  });
});

describe("dropForeignImages", () => {
  it("takes out pasted images from other origins and keeps the rest", () => {
    const pasted = '<p>A<img src="https://example.com/a.png">B</p><img src="https://app.example.com/api/media/wiki/b.webp"><img>';
    const { html, dropped } = dropForeignImages(pasted, ORIGIN);
    expect(dropped).toBe(2);
    expect(html).toBe('<p>AB</p><img src="/api/media/wiki/b.webp">');
  });

  it("leaves HTML without foreign images as it came", () => {
    const pasted = '<p style="color: red">Text</p><img src="/uploads/a.webp">';
    expect(dropForeignImages(pasted, ORIGIN)).toEqual({ html: pasted, dropped: 0 });
  });
});
